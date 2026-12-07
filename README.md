# Patchbay

Patchbay is a self-hosted MCP toolbox for named external-service Connections, shared through live Access Group policies. One server will provide a browser dashboard, management endpoints, and an MCP interface, with CLI administration.

The runnable workspace starts one durable installation, creates its single Owner through local CLI or private-code browser setup, protects dashboard/management access with persisted password sessions, recovers Owner access through the stopped-server local CLI, manages named remote MCP Connections and Access Group grants in the dashboard and CLI, and supports authenticated online administration through private target-bound CLI profiles. Consumers enroll independent OAuth clients into Access Groups, search permitted tools, and invoke the intended Connection through the protected MCP endpoint. Container packaging and the macOS per-user background service use the same foreground application.

## Run locally

Use Node.js 24.15–24.x (development patch in `.node-version`) and pnpm 12.6.0.

Dependency installation from a source checkout needs `node-gyp` on PATH and its [platform prerequisites](https://github.com/nodejs/node-gyp#installation). On macOS, these include a supported Python version and Xcode Command Line Tools; the build also uses their Swift compiler for the optional Slack login launcher. CI pins `node-gyp` 12.3.0:

```sh
npm install --global node-gyp@12.3.0
pnpm install --frozen-lockfile
pnpm build
# Run setup while the server is stopped; the password prompt has no echo.
pnpm patchbay owner setup --data-dir "$HOME/.patchbay"
pnpm patchbay serve --data-dir "$HOME/.patchbay"
```

Open [localhost:7331/login](http://localhost:7331/login) and sign in with the Owner identifier/password. The public installation status remains at `/`. In another terminal:

```sh
pnpm patchbay status --url http://localhost:7331
pnpm patchbay status --url http://localhost:7331 --json
pnpm patchbay --help
```

Stop the foreground server with Ctrl-C. Starting with the same directory preserves its identity, creation time, and key. Defaults and failure/recovery behavior are defined in the [installation contract](docs/design/installation-contract.md).

Flags override `PATCHBAY_DATA_DIR`, `PATCHBAY_HOST`, `PATCHBAY_PORT`, and `PATCHBAY_ORIGIN`. A non-loopback bind such as `--host 0.0.0.0` needs no host allowlist. Owner access works through the address you visit; `--origin` advertises the consumer OAuth identity. The operator supplies network exposure and HTTPS; an HTTPS proxy preserves Host and overwrites `X-Forwarded-Proto: https`. See the [Owner origin rules](docs/design/owner-access-contract.md#origin-proxy-and-browser-request-boundaries). Use one active server per private, durable data directory; retain SQLite, its installation key, and `installation-state.json` together. An incomplete established installation fails with recovery guidance; restore matching state from backup before restarting.

To let a hosted MCP consumer reach one Access Group, configure the [Owner public listener](docs/operations/public-consumer.md#expose-one-owner-access-group). It has a separate HTTPS OAuth origin, shares live permissions with the private installation, and excludes Owner administration and other groups. The dashboard shows the public MCP URL for that group. The operator controls public exposure. Collaborative installations use their existing OAuth MCP endpoint for interactive and unattended Clients. See the [Bot listener cutover](docs/operations/public-consumer.md#replace-a-retired-bot-listener).

For browser setup, replace terminal setup with the following stopped-server command, then start the server and open the installation at `/setup`:

```sh
pnpm patchbay owner bootstrap --data-dir "$HOME/.patchbay" --output "$HOME/patchbay-setup-code"
```

The output path must be new; the code is written privately, expires after 15 minutes, and works once. Enter it in the setup form, then sign in. For unattended terminal setup, use `--identifier EMAIL --password-stdin` and supply the password through stdin; never put passwords or setup codes in arguments, URLs, or ordinary JSON output. Repeat setup is rejected. See the [Owner access contract](docs/design/owner-access-contract.md) and [T2 delivery record](docs/design/t2-delivery.md) for security boundaries and verification.

To recover lost Owner access, stop the server or its supervisor, then run the local CLI as the installation’s owning OS account:

```sh
pnpm patchbay owner recover --data-dir "$HOME/.patchbay"
```

The terminal offers the existing identifier and a hidden new-password prompt, and warns that every Owner session and Management Credential will be revoked. Restart with the same directory and sign in at `/login` with the replacement credentials. For unattended recovery, supply `--yes --password-stdin`; optionally select `--identifier EMAIL` and `--json`. Passwords are never arguments or environment inputs. Recovery requires the matching database/key, rejects remote URLs/profiles and a running server, and issues no session/token. A missing Owner requires setup; a lost installation key requires matching complete backup state. See the [T3 delivery record](docs/design/t3-delivery.md).

## Develop the full stack

From the workspace root, run `pnpm dev`. Open the placeholder site at
`http://localhost:3005` and the dashboard at `http://localhost:3006`. The
human MCP resource is `http://localhost:4005/mcp`. Ctrl-C stops all three.
The dashboard is built before the server starts. Restart the dev command to
pick up dashboard or server changes.

`pnpm dev` loads an optional `.env` from the workspace root. Exported shell
variables take precedence.

To reach the Vite site through a reverse proxy, set
`__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS` in `.env` to the proxy hostname.
Use a hostname without a scheme or port.

To develop locally against the hosted staging database, use the same private
configuration in each worktree.

```dotenv
DATABASE_URL=postgresql://USER:PASSWORD@HOST:PORT/DATABASE
AUTH_SECRET=<shared application secret>
GITHUB_CLIENT_ID=<development GitHub OAuth app ID>
GITHUB_CLIENT_SECRET=<development GitHub OAuth app secret>
ALLOW_SIGNUP=false
PATCHBAY_APP_OWNER_GITHUB_ID=<your numeric GitHub account ID>
```

Use a direct or session-affine database URL reachable from the developer
machine. All processes using that database need the same `AUTH_SECRET`. For
a new database, generate it once with `openssl rand -hex 32`. To adopt an
existing installation, follow the [key migration instructions](docs/adr/0035-share-postgres-configuration-across-app-processes.md).
Dashboard and MCP listeners still run locally. Register the local dashboard's
`/api/auth/callback/github` with its GitHub OAuth App.

Run `gh api user --jq .id` while signed in to GitHub to find your account ID.
Configure that ID on each server process and restart. With `ALLOW_SIGNUP=false`,
the configured app owner can sign in to a fresh installation. Existing accounts
can always sign in with their linked GitHub identity.

In **Profile → Create account invitation**, the App Owner creates and shares
a single-use signup link. In **Shared Workspace → Invite member**, Workspace
Owners and Admins create equivalent links for a role within their authority.
An invited new User receives a Personal Workspace and joins the Shared Workspace
if the link includes membership. A returning User confirms before joining.

Links expire after seven days. Leave the recipient field blank for a shareable
link or enter a verified GitHub email to restrict who can redeem it. View
history under **Account invitations** in Profile or **Invitations** in a
Shared Workspace. Both tables show when links were used and let you revoke
active links or delete inactive entries.

Set `ALLOW_SIGNUP=true` to open public registration. The previous variable name
`SIGNUPS_ENABLED` is also accepted. [Hosted signup policy](docs/adr/0036-use-environment-controlled-signup-for-hosted-accounts.md)

For self-hosted operator onboarding, omit both signup variables and follow the
[installation claim instructions](docs/operations/docker.md#claim-the-installation).
Without a database URL, development uses SQLite under `.patchbay-dev/`.
Use a client callback
hostname different from the dashboard hostname, such as a `localhost`
callback with `PATCHBAY_ORIGIN=http://127.0.0.1:3006`.

The listeners default to loopback. For a reverse proxy, set
`PATCHBAY_ORIGIN` and `PATCHBAY_MCP_ORIGIN` to the advertised dashboard and
human MCP HTTPS origins. Forward each Host to its own port and set
`X-Forwarded-Proto: https` on dashboard requests. Set `PATCHBAY_DEV_SITE_PORT`,
`PATCHBAY_PORT`, or `PATCHBAY_MCP_PORT` to change the local ports. See the
[development topology](docs/design/development-topology.md) and the
[human client callback rules](docs/design/collaborative-pilot-contract.md#human-mcp-client-callbacks).

Run `PATCHBAY_TEST_POSTGRES_BIN=/path/to/postgres/bin pnpm test:dev` for the
isolated root-command and OAuth proxy journeys on PostgreSQL and SQLite.

## macOS background service

From a complete release at a stable path, install the same foreground server under the logged-in user's LaunchAgent:

```sh
patchbay service install --data-dir "$HOME/.patchbay" --origin http://localhost:7331
patchbay service status --json
patchbay service stop
patchbay service start
patchbay service restart
patchbay service uninstall
```

The Agent starts at login, survives terminal/SSH disconnect while the login remains active, restarts after a process crash and stops at logout. Reboot resumes after user login; sleep suspends availability. Stop unloads it until start or the next login. Uninstall preserves the installation database, key and state. Service control is local-only and grants no Owner/remote management authority. See [native service operations](docs/operations/native-service.md) for private configuration, logs, failure recovery and lifecycle verification limits. Other platforms use foreground serving with their host supervisor or Docker.

## Slack sign-in on your computer

Install [SlackCLI](https://github.com/shaharia-lab/slackcli) and the complete Patchbay release on the computer where you will sign in. On macOS, register the local launcher once for your exact Patchbay installation:

```sh
patchbay slack install-helper --url https://patchbay.example
```

In Patchbay, choose **Add connection → Slack → Other Slack setup methods → Use an existing browser session → Sign in to Slack**. Continue in the Owner setup page, finish normal Slack sign-in in its dedicated browser, and choose one workspace/user. Patchbay verifies and encrypts that session and confirms the Connection automatically. The server can run on another machine; later Slack calls do not need the local computer online. This uses an unofficial browser session, requires no developer app or channel bot, and needs explicit reconnect after session expiry.

Use `--executable /absolute/path/to/slackcli` or `--browser /absolute/path/to/chromium` during helper installation when needed. Keep the release at a stable path; rerun installation after moving it or deliberately replacing the target installation. The launcher accepts only its configured origin and installation identity. On other platforms, `patchbay slack connect --url https://patchbay.example` starts the same browser handoff; `--no-browser` prints its non-secret setup URL. Existing selected-file imports and official Slack app OAuth remain available. See the [local login contract](docs/design/slack-local-login-contract.md) for authority and lifecycle details.

## Verify and assemble

```sh
pnpm exec playwright install chromium
pnpm quality
pnpm test
pnpm release
```

`pnpm quality` runs the formatting, lint, import organization and type checks used on pull requests. Use `pnpm format` to apply formatting. See the [code style guide](docs/agents/code-style.md#enforcement).

`pnpm test` builds the workspace and runs real CLI/HTTP/browser integration tests with temporary durable state, followed by a fresh-install build-cache regression. `pnpm test:build-cache` runs that regression alone; it checks the public Owner journey on cold builds and restored builds. Workspace linking and cache requirements are defined in the [architecture guide](docs/agents/architecture.md#organize-by-responsibility). `pnpm test:installation --grep 'a restart'` runs a targeted test against an existing build.

`pnpm release` assembles `release/patchbay-0.1.0-<os>-<arch>/` and a matching `.tar.gz`, including `bin/patchbay`, the server, dashboard assets, migrations, and production dependencies. Assembly replaces the generated artifact for that version/platform. Keep installation data outside `release/`. Extract and keep the entire directory together; Node is required, pnpm is not required at runtime. Assemble on the target OS/architecture for the native SQLite dependency. Platform evidence is recorded per delivery; native service and cloud acceptance remain separate gates. See [Docker installation](docs/operations/docker.md) for versioned target builds, Compose, private volumes and upgrades.

## Planning and conventions

Read [AGENTS.md](AGENTS.md), the [implementation handoff](docs/design/v1-implementation-handoff.md), and the [delivery workflow](docs/agents/workflow.md) before selecting work. Live GitHub blockers are canonical.

- [Published v1 specification](https://github.com/christianalares/patchbay/issues/1) and [local mirror](docs/design/v1-spec.md).
- [Approved issue breakdown](docs/design/v1-ticket-breakdown.md).
- [Domain glossary](CONTEXT.md), [ADRs](docs/adr), and [installation contract](docs/design/installation-contract.md).
- [T1 delivery and verification](docs/design/t1-delivery.md) and [T2 Owner administration](docs/design/t2-delivery.md).

The workspace uses pnpm/Turborepo, TanStack Start/Query with Mira/Base UI primitives, Hono, shared services, browser-safe contracts, and SQLite through Drizzle. These boundaries do not imply independently deployed services. Real provider/client checks, owner UX acceptance, and macOS login/reboot checks remain separate from automated results.

## Remote MCP Connections

The Connections dashboard creates, inspects, edits, probes and removes named remote MCP Connections. Each Connection has its own saved credentials. Choose no authentication, an opaque Bearer secret, or an API key in one fixed non-reserved header. Saved secrets cannot be revealed. A blank secret on edit retains an unchanged binding; changing endpoint, network, protocol or credential header requires a replacement. Removing a Connection erases local credentials and does not revoke a provider grant.

Select modern `2026-07-28`, or an explicit legacy `2025-11-25`, `2025-06-18` or `2025-03-26` revision. Probe performs real bounded discovery and shows supported versus quarantined tools. Failed or incomplete discovery marks old observations unavailable. A rejected credential requires explicit replacement. Probe does not invoke a tool; consumer discovery/dispatch follows its own issue.

Public targets must resolve entirely to public addresses. Explicit internal targets may use private/loopback addresses; metadata and link-local targets are always denied. Credentials require HTTPS, with an explicit plaintext acceptance available for one internal HTTP endpoint. Requests pin validated DNS addresses, verify TLS and never follow redirects.

Stopped-server CLI commands use the same services and require the current Owner password for each command. The running server holds an exclusive lock; stop it before using this local adapter. It creates no reusable login, session, token or profile. Supply bounded JSON through stdin, for example from a private operator input file; never put passwords or upstream secrets in argv or environment variables.

```sh
pnpm patchbay connection create --data-dir "$HOME/.patchbay" --input-stdin --json < /private/operator-input.json
pnpm patchbay connection list --data-dir "$HOME/.patchbay" --input-stdin --json < /private/password-input.json
pnpm patchbay connection inspect --id CONNECTION_UUID --data-dir "$HOME/.patchbay" --input-stdin --json < /private/password-input.json
pnpm patchbay connection probe --id CONNECTION_UUID --data-dir "$HOME/.patchbay" --input-stdin --json < /private/password-input.json
pnpm patchbay connection edit --id CONNECTION_UUID --data-dir "$HOME/.patchbay" --input-stdin --json < /private/operator-input.json
pnpm patchbay connection remove --id CONNECTION_UUID --data-dir "$HOME/.patchbay" --input-stdin --json < /private/removal-input.json
```

Create input has `password` and `connection` members. Connection settings are `name`, `providerName`, `endpoint`, `network` (`public`/`internal`), `allowPlaintextCredentials` (boolean), `protocolVersion`, and `credential`. The credential is `{ "type": "none" }`, `{ "type": "bearer", "secret": "…" }`, or `{ "type": "header", "headerName": "X-API-Key", "secret": "…" }`. Edit uses the same shape with the current `connection.revision`; omit `secret` to retain it. List/inspect/probe take `{ "password": "…" }`; removal also takes the current top-level `revision`. Success JSON goes to stdout; safe failure JSON goes to stderr with a nonzero exit. Receipts never contain saved secrets. Restart the same installation to see changes in the dashboard.

A static custom MCP Connection can contain up to eight named credential scopes for the same declared source account, service installation or resource. Use **Inspect → Credential scopes** to add a token or consolidate an existing saved Connection without revealing its secret. Each tool uses one credential; overlapping identical definitions share one tool, conflicting definitions are unavailable, and a denied call never retries with another token. Adding authority requires existing grants to use Selected tools. Consolidation can preserve current effective permissions from both original Connections by freezing them as Selected tools; future tools require selection. It rejects a merge when a group would be switched to an unpermitted credential route. [The scope contract](docs/design/mcp-credential-scopes-contract.md) records these boundaries.

CLI parity uses `connection add-scope`, `replace-scope`, `remove-scope`, and `consolidate`; select the target with `--id`, and use `--scope-id` for replacement/removal. Pass JSON through `--input-stdin`, with the current `revision`. Add input includes `label`, non-secret `sourceIdentity`, `confirmSameSource: true`, and `credential`; consolidation uses `sourceId`, `sourceRevision`, `label`, `sourceIdentity`, `confirmSameSource: true`, and `confirmFreezeAccess: true`. Stopped-local commands additionally require `password`; online commands use the configured management profile. Protocol-only edits can retain and safely rebind static secrets when the endpoint/network/credential profile is unchanged.



## Online CLI administration

Open **Settings → CLI access**, enter a name, 1–90 day expiry (default 30), and your current Owner password. Save the new Management Credential when shown; it cannot be read back. Every credential grants full Owner management access and can be revoked independently. Owner sessions and Management Credentials provide no consumer MCP authority.

```sh
pnpm patchbay auth login --url https://patchbay.example --profile home
pnpm patchbay connection list --profile home --json
pnpm patchbay connection create --profile home --input-stdin --json < private-connection-input.json
pnpm patchbay connection inspect --profile home --id CONNECTION_UUID --json
pnpm patchbay connection probe --profile home --id CONNECTION_UUID --json
pnpm patchbay connection edit --profile home --id CONNECTION_UUID --input-stdin --json < private-connection-input.json
pnpm patchbay connection remove --profile home --id CONNECTION_UUID --input-stdin --json < private-removal-input.json
pnpm patchbay auth logout --profile home --json
```

Login prompts for the credential with echo disabled; `--token-stdin` supports automation. Connection create/edit input contains `connection` settings as above, without an Owner password; removal takes `{ "revision": N }`. Read/probe commands need no stdin. Local online administration uses this same HTTP path. Failures are safe JSON on stderr and have a nonzero exit code.

Profiles are owned mode 0600 regular files inside separate mode 0700 `~/.patchbay-cli` storage; symlinks, hardlinks and unsafe permissions are refused. Use `--cli-dir PATH` to isolate CLI state. Profiles bind the exact canonical origin and stable installation ID. A `--url` override cannot send a saved credential to a different origin, and public installation identity is checked before credential transmission. Authenticated redirects are refused; normal TLS verification remains enabled. Non-loopback HTTP requires explicit `--allow-insecure-http` at enrollment and transmits credentials without TLS; this choice affects only that profile. Scripts may supply `PATCHBAY_MANAGEMENT_TOKEN` with an explicit `--url` and no profile, without saving it. Tokens never belong in arguments, URLs or ordinary JSON output.

`credential list` and `credential revoke --id ID` use the same online target/profile flags. `credential create --input-stdin --output NEW_PRIVATE_FILE` takes `{ "label": "Laptop", "days": 30, "password": "CURRENT_PASSWORD" }`; interactive use prompts instead. The one-time token goes only to an interactive terminal or a new private output file, and JSON returns non-secret metadata. A token alone cannot issue another token.

`owner change --input-stdin` takes `{ "identifier": "owner@example.test", "password": "REPLACEMENT_PASSWORD", "currentPassword": "CURRENT_PASSWORD" }`. Like **Settings → Owner credentials**, it requires current-password proof on that request and atomically revokes every Owner session and Management Credential, including the caller. Sign in and enroll replacement credentials afterwards. `owner logout-all` signs out browsers while preserving CLI credentials. `auth logout` revokes its credential and erases the local profile; during an outage it erases locally, exits unsuccessfully, and reports remote revocation as unconfirmed so the Owner can finish in Settings.

Owner recovery remains a stopped-local operation; it accepts no remote target/profile and revokes every Owner token/session while preserving Connection credentials and Access Group IDs/policies. Native service control remains the separate local capability in #33. Future resource management extends the shared services and both adapters. See the [Owner access contract](docs/design/owner-access-contract.md).

## Encrypted installation export

Settings shows export status and CLI guidance. Online export requires an enrolled Management Credential and your current Owner password on this request. The CLI prompts for that password and a separate backup secret with echo disabled; confirm the backup secret and keep it separately from the artifact.

```sh
pnpm patchbay backup export --profile home --output /private/backups/new-installation.pby --json
pnpm patchbay backup export --profile home --output /private/backups/another.pby --backup-secret-file /private/backup-secret --password-file /private/owner-password --json
pnpm patchbay backup export --data-dir "$HOME/.patchbay" --output /private/backups/stopped.pby --backup-secret-stdin --json
```

The last command requires the server to be stopped and exclusive private-directory ownership. It does not need an Owner password. Online `--url URL` with `PATCHBAY_MANAGEMENT_TOKEN` also works under the management transport rules above. Secret input files must be owned regular single-link mode-0600 files in private directories. Use a unique passphrase of 16–1,024 UTF-8 bytes or a generated random secret; preserve spaces exactly. Neither backup secret nor password belongs in argv or environment variables. Two inputs cannot share stdin. There is no backup-secret reset, escrow or recovery shortcut.

Choose an absent output filename in an owned private directory. Export writes an exclusive private temporary file, checks framing, requests file/parent durability and publishes without overwriting an existing file. An unconfirmed-publication error means a complete backup may already exist: inspect it and choose a new filename. Never overwrite an earlier backup on retry. Interrupted downloads are incomplete. Private plaintext staging is removed after completion/cancellation; cleanup failures require inspecting the private installation directory before retrying.

Export includes the complete committed SQLite snapshot, matching installation key and authenticated published marker. It pauses new writes/tool handoffs for a bounded drain/capture, then resumes ordinary work before encryption/download. Already dispatched provider work may finish once, and its Activity may fall after the snapshot. Online starts are limited to one per minute, with one active export through download; drain and capture each allow ten seconds and the entire operation allows 180 seconds. A large/busy installation should use stopped export. Revoking the initiating credential or changing Owner authority cancels an unfinished export.

The manifest records the current online origin or last successfully listened origin for stopped export. Legacy/setup-only installations without that recovery metadata require stopped `--origin URL`; the value never configures server hosting. WAL/locks/logs/binaries/host configuration and separate CLI profiles are excluded. Encryption protects contents but reveals approximate size. Restore is not yet implemented in this slice; the [recovery contract](docs/design/backup-restore-contract.md) requires fresh Owner/consumer authority, group/provider/catalog review and any changed-origin callback/client repairs. An export does not prove restored provider or consumer continuity.

## Access Groups and grants

The Access Groups dashboard creates, lists, inspects, renames and deletes policies over the shared Connection catalog. Grant a Connection with **All tools**, **Selected tools**, or **Read-only**, then use **Manage tools** to review definitions and configure its rules. All tools includes current and future valid tools; Selected tools requires explicit current-definition selection; Read-only requires Owner classification. Explicit blocks deny in every mode. Several groups can share a Connection with independent saved policies; removing one group's grant leaves the Connection and every other group unchanged. Global Connection removal removes its references from all groups. Group deletion keeps shared Connections and discards that group's grants. Names are display text: rename preserves the ID, and reusing a deleted name creates a new ID without inherited grants.

Access Group CLI management uses the running server and the same Management Credential path for local-online and remote targets. It requires no additional Owner password. Read the saved revision with inspect before writing:

```sh
pnpm patchbay access-group create --profile home --input-stdin --json < group.json
pnpm patchbay access-group list --profile home --json
pnpm patchbay access-group inspect --profile home --id GROUP_ID --json
pnpm patchbay access-group rename --profile home --id GROUP_ID --input-stdin --json < rename.json
pnpm patchbay access-group grant --profile home --id GROUP_ID --connection-id CONNECTION_ID --input-stdin --json < grant.json
pnpm patchbay access-group remove-grant --profile home --id GROUP_ID --connection-id CONNECTION_ID --input-stdin --json < revision.json
pnpm patchbay access-group remove --profile home --id GROUP_ID --input-stdin --json < revision.json
```

Create input is `{ "name": "Work clients" }`; rename is `{ "name": "New name", "revision": N }`; grant is `{ "revision": N, "mode": "all" }` (also `selected` or `read-only`); remove/remove-grant use `{ "revision": N }`. IDs come from the corresponding list/inspect operations. Stale writes return `ACCESS_GROUP_CHANGED` without applying changes; inspect again and retry with the current revision. The dashboard retains failed form input. The HTTP API uses `/api/management/v1/access-groups` (GET/POST), `/:id` (GET/PATCH/DELETE) and `/:id/grants/:connectionId` (PUT/DELETE) with those same JSON bodies. Ordinary output contains saved policy metadata only.

Each group has a generated reusable Enrollment Password. Existing groups receive one atomically on upgrade without changing their IDs, generations or grants. Ordinary create/list/inspect output never includes it. In the inspector, select **Reveal Enrollment Password** and prove the current Owner password; save/share it privately. The reveal starts masked and clears when dismissed. The same inspector lists each independent Client Authorization. See the [T5 delivery record](docs/design/t5-delivery.md) for group policy management.

## Tool policies

In an Access Group inspector, choose **Manage tools** for a granted Connection. Review the full untrusted definition and hints alongside the named Connection/target. The Owner's classification is installation-wide for that exact Connection/tool/definition; it does not grant a Connection or select a tool. Names, HTTP methods and upstream hints never establish Read-only trust. Selection and allow mean the same approval; neither overrides the Read-only ceiling.

Changed or missing definitions invalidate approvals durably. Reappearance with identical bytes still needs fresh review. Blocks persist across changes and disappearance; removing a block does not revive invalidated approvals. Display-only Connection renaming preserves approval. Mode switches retain saved rules and evaluate the new mode immediately for existing clients.

```sh
pnpm patchbay tool-policy inspect --profile home --group-id GROUP_ID --connection-id CONNECTION_ID --json
pnpm patchbay tool-policy set --profile home --group-id GROUP_ID --connection-id CONNECTION_ID --tool-id TOOL_ID --input-stdin --json < rules.json
pnpm patchbay tool-policy classify --profile home --connection-id CONNECTION_ID --tool-id TOOL_ID --input-stdin --json < classification.json
```

Inspect returns the current group `revision`, tool `fingerprint`/`observationRevision` and `classificationRevision`, saved approval state, classification provenance and effective decision/reason. Rule JSON contains `{ "revision": N, "definitionFingerprint": "sha256:…", "observationRevision": N, "selected": true, "blocked": false }`; either rule field may be omitted to preserve it. Classification JSON contains `{ "definitionFingerprint": "sha256:…", "observationRevision": N, "classificationRevision": N, "classification": "read-only" }` (also `unknown` or `mutating`). Missing definitions can retain/remove blocks but cannot receive selection/classification approval. Stale writes fail with refresh guidance: probe the Connection, inspect policy, review its current definition, and retry. Failed dashboard input stays available until explicit refresh or success.

These online commands use the existing Management Credential/profile rules. The management API exposes group inventory at `GET /api/management/v1/access-groups/:id/grants/:connectionId/tools`, per-tool rules at `PUT …/tools/:toolId`, and classification at `PUT /api/management/v1/connections/:id/tools/:toolId/classification`, using the same bodies. See the [policy contract](docs/design/tool-policy-contract.md) and [T8 delivery](docs/design/t8-delivery.md) for ordering, verification and limits.

## Consumer enrollment and OAuth

Give consumer software the inspector's public `https://patchbay.example/mcp/GROUP_ID` URL. A client discovers OAuth metadata, dynamically registers (or uses an Owner pre-registration), opens the browser, enters that group's Enrollment Password and explicitly approves access. The browser can remember a separate group proof for seven days; every new authorization still requires consent. Each approval creates its own one-group authorization, including another profile using the same client ID. Consumer enrollment grants no Owner dashboard or management authority.

Access tokens last at most five minutes. Refresh-capable clients receive continuing access after consent, rotate refresh credentials on each use, and must serialize refresh and save replacements atomically. A consumed-token replay invalidates that authorization; a lost replacement can require enrollment again. Refresh has a 30-day inactivity limit and a 365-day absolute authorization deadline. Client RFC 7009 revocation invalidates that authorization's whole family. Owner recovery preserves these consumer credentials and Connection credentials while revoking Owner sessions and Management Credentials.

OAuth requires an advertised HTTPS origin supplied through the operator's reverse proxy. Preserve the configured external Host/Origin and protect direct backend access. For isolated local development, `serve --origin http://127.0.0.1:7331 --dev-consumer-oauth` permits HTTP only when both listening and advertised hosts are literal loopback/localhost. Default HTTP consumer endpoints return 503; management/status retain their existing behavior. This explicit development exception does not establish production client compatibility.

Settings → **OAuth clients** pre-registers native loopback or HTTPS web callback software and lists/removes unused registrations. Confidential secrets appear only in the explicit registration result. Names are self-asserted, and a registration grants no group access. Remote metadata documents, private-use callback schemes, identity/OIDC requests and non-code grants are unsupported. Client callback validation and PKCE remain mandatory.

Authenticated online management uses the same profile/target rules as other commands:

```sh
pnpm patchbay access-group authorizations --profile home --id GROUP_ID --json
pnpm patchbay access-group revoke-authorization --profile home --id GROUP_ID --authorization-id AUTHORIZATION_ID --json
pnpm patchbay access-group reveal --profile home --id GROUP_ID --input-stdin --output NEW_PRIVATE_FILE --json < private-owner-proof.json
pnpm patchbay access-group reset-access --profile home --id GROUP_ID --input-stdin --output NEW_PRIVATE_FILE --json < private-reset-proof.json
pnpm patchbay oauth-client list --profile home --json
pnpm patchbay oauth-client register --profile home --input-stdin --json < public-client-metadata.json
pnpm patchbay oauth-client register --profile home --input-stdin --output NEW_PRIVATE_FILE --json < confidential-client-metadata.json
pnpm patchbay oauth-client remove --profile home --id CLIENT_ID --json
```

The Access Group inspector lists each Client Authorization's ID, client ID,
self-reported label, status and expiry. **Revoke authorization** confirms the
exact selected grant. The CLI uses that group's listed authorization ID; its
receipt contains only `{revoked, accessGroupId, authorizationId}`. Both use the
same Owner operation as `DELETE /api/management/v1/access-groups/:id/authorizations/:authorizationId`
(JSON Content-Type and the normal management authentication/origin protections).
All codes, access tokens and current/rotated refresh descendants of that grant
fail on subsequent use, including after restart. Independent grants with the
same client ID or group keep working. Already dispatched work may finish.
Remembered enrollment proof and the Enrollment Password remain valid, so their
holder can explicitly consent a new authorization. Use **Reset access** to invalidate enrollment authority too.
Failed dashboard revocation keeps the selected grant and error available to
retry. Client labels are not verified people or devices.

**Reset access** in the group inspector requires the current Owner password and explicitly replaces its Enrollment Password, remembered browser enrollment, pending interactions/codes and all Client Authorizations/access/refresh families. The public MCP URL, Connection credentials, grants, tool modes/rules/classifications and other groups stay intact. Already dispatched work may finish; later work fails even if it was prepared earlier. Consumers re-enroll with the new password.

The CLI `reset-access` input is `{ "currentPassword": "CURRENT_OWNER_PASSWORD", "revision": N, "generation": N }`, using the current metadata from `access-group inspect`. The same Owner service is available at `POST /api/management/v1/access-groups/:id/access/reset`; its body contains only those three fields. Stale inputs fail without resetting again. Explicit secret responses are no-store; the dashboard starts masked and clears on dismissal/navigation/session loss. CLI output goes only to an interactive terminal or a selected new mode-0600 file; ordinary JSON contains `{reset,accessGroupId,revision,generation}`. Existing output paths are refused before sending the reset. If a reset response or secret delivery is lost, its committed state is not rolled back or automatically repeated: use password-checked **Reveal Enrollment Password** / `access-group reveal` to recover the current secret. See [T10 delivery](docs/design/t10-delivery.md) for evidence and limits.

Upgrading from a version before T10 requires restarting any incomplete OAuth interaction. Older interactions lack the generation binding and fail closed. Existing registrations, remembered group proofs and established Client Authorizations continue normally until explicitly reset/revoked.

Reveal input is `{ "currentPassword": "CURRENT_OWNER_PASSWORD" }`. Registration input uses OAuth names: `client_name`, `application_type` (`native` or `web`), `redirect_uris`, `token_endpoint_auth_method` (`none`, `client_secret_basic`, or `client_secret_post`), `grant_types` (`authorization_code`, optionally `refresh_token`), `response_types: ["code"]`, and `scope: "mcp"`. Native HTTP callbacks must use literal localhost/loopback; web callbacks require HTTPS. Public registrations return metadata-only JSON. Confidential registration and Enrollment Password reveal require an interactive terminal or a selected new mode-0600 file; ordinary JSON contains only receipts. Never put these secrets in argv, URLs, model prompts, or management profiles.

Protected modern and stateless legacy MCP expose exactly `patchbay.search`, `patchbay.describe`, and `patchbay.call`. Search returns compact permitted Connection/tool IDs and definition fingerprints; describe returns the current schemas and untrusted upstream description. Call supplies `connectionId`, `toolId`, `definitionFingerprint`, and a JSON `arguments` object. It requires no prior search session. Same-provider Connections keep distinct IDs and credentials. See the [tool contract](docs/design/tool-policy-contract.md) for exact fields and safe error categories.

Calls refresh the upstream definition, validate without coercion, and recheck current authorization, Connection grant, tool policy, and definition revisions immediately before the native outbound request starts. Grant changes apply to existing clients. Already dispatched work may finish after removal; cancellation cannot undo provider effects. Patchbay never retries a tool invocation automatically. A failure with `mayHaveExecuted: true` requires checking provider state before repeating a possible write. Calls have a 60-second total budget, 256 KiB input and 4 MiB wire/decoded output limits, four active calls per authorization and sixteen per installation, and rolling-minute admission ceilings of 120/600 respectively.

Selected/Read-only policy follows the tool-policy controls above. Owner Activity history is available in the dashboard and management CLI. Actual third-party client/account compatibility remains #39. See the [consumer contract](docs/design/consumer-oauth-contract.md) and [T6 delivery record](docs/design/t6-delivery.md) for the bounded profile and exact evidence.

## Consumer CLI and unattended use

The optional consumer CLI uses the same browser enrollment as other clients.
An operator authorizes a bot once, entering the group's Enrollment Password in
the browser and explicitly approving continuing access. The CLI never reads or
stores that password. Each profile enrolls an independent Client Authorization
for one exact group resource. Owner management credentials cannot substitute.

```sh
pnpm patchbay consumer login --resource https://patchbay.example/mcp/GROUP_ID --profile bot
pnpm patchbay consumer search --profile bot --query search --json
pnpm patchbay consumer describe --profile bot --connection-id CONNECTION_ID --tool-id TOOL_ID --json
pnpm patchbay consumer call --profile bot --input-stdin --json < private-call.json
pnpm patchbay consumer status --profile bot --json
pnpm patchbay consumer logout --profile bot --json
```

`private-call.json` contains `{connectionId,toolId,definitionFingerprint,arguments}`.
Use the exact IDs/fingerprint returned by search/describe. Arguments travel only
through bounded stdin JSON (16 KiB); no invocation arguments or bearer/refresh
tokens go in argv. Readable output prints returned content; `--json` preserves
the public MCP result, including `content`, `structuredContent` and `isError`.
An intentional tool-error result has nonzero exit status while retaining useful
returned content. Generated errors exclude provider exception bodies and secrets.

Consumer profiles default to `~/.patchbay-consumers`, separate from the Owner's
`~/.patchbay-cli`. Every consumer command accepts `--consumer-dir PATH`.
The owned directory must be mode0700 and its regular files mode0600, without
symlinks or hardlinks. Storage paths must be canonical and cannot traverse a
symlink; supply their real filesystem path with `--consumer-dir`. Credentials
bind the exact issuer/resource and installation ID. Changed targets fail before
disclosure; profiles are never rebased. HTTPS
uses ordinary certificate verification and refuses redirects. Only explicit
`--dev-consumer-oauth` on login allows loopback HTTP development.

`login --no-browser` prints the authorization URL for an operator to open on the
same machine as the CLI's loopback callback. With `--json`, the first output line
is `{authorizationUrl}` and the final line is the safe authorization receipt.
The callback uses random state, S256, exact issuer/path/Host and a single pending
attempt. Enrollment needs the browser even for bots; there is no password grant
or unattended consent bypass.
Cancelling in the browser completes with safe denial guidance; standard error
annotations are bounded and their contents are neither displayed nor followed.

New CLI processes and server restarts continue from private credentials. Before
access expires, commands serialize refresh across processes, read the latest
profile under its lock and durably save a rotated replacement before use. The
old refresh credential is removed before the single refresh POST, so crashes,
lost responses or failed persistence cannot replay it. A successful response
that omits a replacement retains its original refresh value. After a crashed
process, inspect the private `.PROFILE.lock` file and confirm its process is gone
before removing that lock. Uncertain refresh requires `consumer logout` followed
by explicit `consumer login`; revoked or expired authority gives that guidance.
The 30-day inactivity and 365-day absolute limits still apply.

Tool commands never open a browser, widen OAuth scope or automatically repeat an
invocation, including after 401/403, header mismatch or response loss. When a
tool may have executed, check provider state before repeating a possible write.
`status` reports safe local metadata only. `logout` uses the bound discovered
revocation endpoint and erases the local profile. If offline or remote revocation
is unknown, it still erases locally and asks the Owner to revoke that authorization.
Logout also removes owned regular mode0600 `.PROFILE.UUID.tmp` snapshots from
interrupted writes, scoped to that exact profile. Other profiles and unrelated
files remain. Unsafe links, permissions or ownership produce explicit incomplete
cleanup guidance and never a false erasure receipt.
Controlled developer evidence is recorded in [T12 delivery](docs/design/t12-delivery.md);
actual external clients, reachability and a real unattended consumer remain #39.

## Activity

The Owner's **Activity** page and authenticated online/remote CLI show call time,
Access Group and Client Authorization, Connection/tool, outcome, duration and a
non-secret correlation ID. Use that ID from a safe MCP error to find its call.
Client labels are self-reported text. New records preserve call-time labels across
renaming/deletion; existing records from earlier versions retain their IDs with
unavailable labels. Unavailable or guessed targets have no resolved labels.

```sh
pnpm patchbay activity list --profile home --json
pnpm patchbay activity list --profile home --outcome denied --group-id GROUP_ID
pnpm patchbay activity list --profile home --correlation-id CORRELATION_ID --json
```

The read-only management endpoint is `GET /api/management/v1/activity`. Optional
filters are `groupId`, `authorizationId`, `connectionId`, `toolId`, `correlationId`,
`outcome`, inclusive UTC ISO `from`/`to`, `limit` (1–100, default 50), and `cursor`.
CLI flags use kebab case (`--authorization-id`, `--connection-id`, and so on).
Results are `{items,nextCursor?}`, newest first by call time and correlation ID.
Pass `nextCursor` with unchanged filters and page size. Cursors are authenticated
and installation/Owner-generation bound; restart pagination after an Owner
credential change or rejected cursor. Pages follow stable keys rather than a
snapshot of concurrent calls. They never grant authority.

Outcomes distinguish `success`, `denied`, intentional provider `tool-error`,
`provider-error`, `cancelled`, `timed-out`, and `unknown-after-dispatch`. A failed
call that crossed the provider handoff has `mayHaveExecuted: true`; inspect provider
state before explicitly retrying it. Patchbay never automatically retries calls.
Unauthenticated MCP requests fail before a trusted call binding exists and are
not attributed to an invented group/client. Search/describe content is not call
history. No exactly-once execution journal is promised.

Activity stores an explicit metadata allowlist. Request arguments, search text,
results, error bodies, cancellation reasons, credentials and headers are excluded.
No diagnostic payload capture/export is provided. A record expires exactly when
its start time is 30 × 24 hours old. Startup, call completion, history reads and
a 60-second background sweep delete expired metadata; reads always exclude it at
the exact boundary, including quiet installations. SQLite filesystem/free-page
secure erasure and removal from operator backups are not promised by retention.

See [ADR 0006](docs/adr/0006-client-controlled-interactive-confirmations.md), the
[tool contract](docs/design/tool-policy-contract.md) and the
[T11 delivery record](docs/design/t11-delivery.md) for policy and evidence.

## OpenAPI Connections

Create a Connection with `adapter: "openapi"`, an explicit `endpoint` base URL,
`network`, plaintext-credential acceptance, and the existing no-auth, Bearer or
header-key profile. Keep `protocolVersion: "2026-07-28"` in management JSON for
compatibility; OpenAPI uses HTTP operations instead of MCP negotiation. The
dashboard offers **Connection type → OpenAPI service**, then **Import OpenAPI**
in its inspector. Import and probe validate local descriptions without invoking
an operation.

`securityScheme` selects the exact named security branch shared by operations
(empty selects no authentication). Optional `securitySelections` maps an exact
operation key to an explicit override, including `""` for a declared no-auth
branch. For example:

```json
{"securityScheme":"Auth","securitySelections":{"[\"openapi\",\"GET\",\"/public\"]":""}}
```

The inspector's **Choose operation security** action edits one override. CLI
`connection edit --input-stdin` accepts the same map in its `connection` settings.
Unavailable/mismatched alternatives never fall back to no authentication. A
selected no-auth operation sends no saved credential, even on an authenticated
Connection. Setup changes invalidate observed definitions and approvals; probe
and review again. Existing credentials are retained only for unchanged credential
bindings; new endpoints, adapters or credential profiles require replacement.

Import a regular UTF-8 JSON file (maximum **4 MiB**) at the current Connection
revision:

```sh
pnpm patchbay connection import-openapi --profile home --id CONNECTION_UUID --revision 2 --document ./service.json --json
pnpm patchbay connection import-openapi --url https://patchbay.example --id CONNECTION_UUID --revision 2 --document ./service.json --json
pnpm patchbay connection import-openapi --data-dir "$HOME/.patchbay" --id CONNECTION_UUID --revision 2 --document ./service.json --input-stdin --json < /private/password-input.json
```

The explicit URL form uses `PATCHBAY_MANAGEMENT_TOKEN`; saved profiles retain their
existing private, target-bound behavior. Stopped-local input contains the current
Owner `password`. A successful import returns the safe Connection summary with an
advanced `revision`, never the raw document or saved secret. Failed imports retain
the applied description; inspect before explicitly retrying an uncertain result.

The management equivalent is authenticated
`PUT /api/management/v1/connections/CONNECTION_UUID/openapi?revision=2` with
`Content-Type: application/json` and the **raw document bytes** as its body. This
one endpoint has its own 4 MiB limit; ordinary management/Start/CLI JSON remains
16 KiB. Browser requests retain exact Origin and `X-Patchbay-Request: 1`
protections. Unknown, duplicate or unsupported descriptions fail safely;
unsupported individual operations remain visible with an unavailable reason in
the inspector.

Use strict JSON OpenAPI 3.0.0–3.0.4 or 3.1.0–3.1.2 within the
[supported upstream profile](docs/design/upstream-profiles-contract.md). Select a
saved base URL matching a declared server (fixed variables use their defaults).
YAML, remote/cyclic references, arbitrary extensions, alternate operation servers,
unsupported schemas/serialization and credential-shadowing headers are refused.
Operation identity is the exact `JSON.stringify(["openapi", METHOD, path])`,
independent of `operationId`. The existing Access Group grants, tool policy,
consumer search/describe/call wrappers and current fingerprints govern invocation.
Arguments contain only declared `path`, `query`, `headers` and `body` members.
No hidden pagination, link fetching, redirects or invocation retries occur.

Upstream OAuth, provider setup/catalog journeys and actual Notion/Google account
acceptance remain their separate issues. Static Bearer credentials do not imply
OAuth refresh or account verification.

### Upstream OAuth Connections

Choose **Upstream OAuth** as a Connection's credential profile. In its inspector,
open **Manage upstream OAuth**, enter the app binding and approved endpoints, then
choose **Preview app guidance** before obtaining client credentials. Register the
displayed stable callback with the provider, enter the completed app credentials,
and **Save app setup**, then choose **Authorize / reconnect**. The Owner
browser session that starts the flow must finish it. The provider callback GET
only renders a local landing page; a protected POST redeems once, and a separate
Owner confirmation applies the staged grant. Account labels are unverified unless
a supported provider supplies reliable identity evidence; the generic adapter
shows **Unverified account**. Cancelled or failed setup leaves working grants in
place. Operators and reverse proxies must redact callback queries from access logs.

The advanced generic editor takes the same setup object as the CLI. Each endpoint
has its own explicit network permission; a Connection's internal resource permission
does not authorize internal issuer endpoints. Setup uses an exact expected issuer,
S256-capable metadata, approved authorization/token endpoints, required scopes,
and one configured client authentication method (`none`, `client_secret_basic`,
or `client_secret_post`). MCP also requires exact protected-resource metadata and
uses its resource indicator. OpenAPI uses only an explicitly configured optional
`resource`; with fixed endpoints and no metadata, explicitly supply `pkceS256: true`
and the provider's `issuerResponseParameterSupported` policy. Provider-specific
fixed authorization parameters cannot replace state, PKCE, client ID, redirect,
scope or resource. Explicit MCP dynamic registration additionally requires
`registration: "dynamic"` and its approved `registrationEndpoint`; it runs only
when saving setup, never during tool work.

Authenticated management CLI equivalents use an online `--url` or private
`--profile`, with `--id CONNECTION_ID`. `connection oauth-setup --input-stdin`
accepts `{ "revision": CURRENT_REVISION, "setup": { ... } }` through stdin;
`oauth-status` returns safe app/callback/scope metadata. `oauth-authorize` returns
the canonical Owner dashboard URL and browser-session requirement. `oauth-cancel --input-stdin` accepts `{ "attemptId": "ATTEMPT_ID" }`; `oauth-disconnect --input-stdin` accepts `{ "revision": CURRENT_REVISION }`. App secrets belong in
protected forms or stdin, never argv. Saved access/refresh tokens and app secrets
have no read-back API. Secret replacement requires new protected input.

The server keeps independent encrypted grants per Connection, including two
Connections sharing one app registration. It serializes proactive refresh within
60 seconds of known expiry and commits rotating replacements before use. Missing
expiry cannot promise unattended lifetime. Invalid/uncertain refresh or failed
persistence requires explicit reconnect, without replaying old refresh tokens.
Tools never open consent or retry after an invocation, including 401/403/429 or a
lost response. Local disconnect erases the grant and saved app credentials; it
makes no provider-revocation claim. A provider may couple app/account grants, so
separate local Connections cannot guarantee independent remote revocation.

Production upstream OAuth accepts an HTTPS callback or HTTP on localhost/literal
loopback, with HTTPS issuer endpoints. `serve --dev-upstream-oauth` permits controlled loopback HTTP only when
both the listener and advertised host are loopback; each HTTP issuer endpoint also
needs explicit `network: "internal"` and `allowLoopbackHttp: true`. This is separate
from consumer OAuth's development flag. Provider Catalog ingestion, required-provider
recipes and real account consent retain their separate delivery/acceptance issues.


### OAuth app guidance and agent prompts

**Preview app guidance** validates a non-secret app binding and shows the current
request-origin callback before the operator creates an OAuth app. It does not save setup,
register an app or start authorization. The callback depends on exact issuer/appId
and the current request origin, independent of browser paths. Register the exact
callback for the address you use; an existing flow keeps its initiating origin.
The public preview accepts the fields in
[the public setup schema](packages/contracts/src/upstream-oauth.ts), including an
optional public client ID, never a client secret or arbitrary authorization
parameters. Completed credential setup still uses `oauth-setup` through protected
input. Public metadata and the selected method must permit explicit MCP dynamic
registration; saving performs one request with no automatic retry. OpenAPI apps
use operator registration.

```sh
pnpm patchbay connection oauth-guidance --profile home --id CONNECTION_ID --input-stdin --json < public-app-preview.json
pnpm patchbay connection oauth-prompt --profile home --id CONNECTION_ID --input-stdin < public-app-preview.json
pnpm patchbay connection oauth-guidance --profile home --id CONNECTION_ID --json
pnpm patchbay connection oauth-prompt --profile home --id CONNECTION_ID
pnpm patchbay connection oauth-prompt --profile home --id CONNECTION_ID --saved-setup --json
```

Preview input is `{ "revision": CURRENT_REVISION, "setup": { ... } }` with the
selected complete public alternative; client ID and secret are unnecessary to
obtain the callback. Without stdin, guidance returns `{state,applied,saved}`.
The prompt command prints the applied guide when available, otherwise the saved
setup preview. `--saved-setup` explicitly selects saved app instructions;
`--json` returns that structured guide, including its exact `prompt` text.
Online `--url` and private `--profile` use the same Management Credential rules.
The management API is
`GET/POST /api/management/v1/connections/:id/oauth/guidance` with those same input/output
shapes. Browser reads use the registered query and previews use its registered
mutation against this shared Owner service.

The optional `guidance` setup field contains an `alternativeId`, `prerequisites`
and `steps` with unique stable IDs and plain text, optional `values` chosen only
from `origin`, `callback`, `clientId`, `scopes`, and optional labelled HTTPS
`documentation`. The combined prerequisite/step limit is 32, each text at most
2,000 characters. Top-level `caveats` and supplied `documentation` are optional.
Ordinary management/CLI JSON retains its 16 KiB transport limit. Value references
are appended as explicit labelled public values; no templates, environment/file
reads, remote scripts, messages, navigation or execution are evaluated. See
[the structured schema](packages/contracts/src/oauth-guidance.ts).

The dashboard shows separate active, saved and last-submitted draft guides, each
with **Copy prompt to your agent** and a selectable text fallback. Saved/draft
instructions are previews, and pending authorizations remain pinned. Remaining
actions follow the current state: authorize saved apps, finish/cancel pending
flows, and show no outstanding setup actions for a connected applied grant.
Provider-supplied recipe steps remain a separate untrusted reference. An origin
change displays the old and current callback and requires provider registration
repair followed by fresh setup/authorization. It does not migrate credentials.
Failed saves retain input only in the mounted form; successful setup clears the
secret-bearing editor through refreshed defaults.

Prompt compilation accepts an explicit public configuration model, excluding
saved secrets, access/refresh tokens, Owner/session/Management Credentials,
Enrollment Passwords and private Connection content. Provider text is escaped
in the browser and delimited as untrusted JSON reference in prompts. Supplied
documentation labels are not verified official-source claims. Current generic
setups identify Owner-local provenance and explicitly report unavailable catalog
revision/digest; catalog snapshots are delivered by the catalog issues.
The helper does not confer permission to provision apps, log in or grant consent.

## Provider Catalog

Open **Provider Catalog** (`/catalog`) to browse versioned setup choices, import a
complete local definition, or configure an explicitly trusted signed source.
Remote sources default to **unconfigured**: no feed is contacted or scheduled
until the Owner supplies its exact URL, catalog identity and independently
obtained Ed25519 public keys. Required Provider recipes land in their separate
implementation slices; this release does not invent a public feed or publisher.

```text
patchbay catalog list --profile laptop --json
patchbay catalog source-preview --profile laptop --input-stdin < source-preview.json
patchbay catalog source-set --profile laptop --input-stdin < confirmed-source.json
patchbay catalog refresh --profile laptop --json
patchbay catalog import --profile laptop --document provider.json --json
patchbay catalog import --profile laptop --document revised-provider.json --id LOCAL_UUID --revision N
patchbay catalog fork --profile laptop --input-stdin < selection.json
patchbay catalog withdraw --profile laptop --input-stdin < withdrawal.json
patchbay catalog create-preview --profile laptop --input-stdin < creation.json
patchbay catalog create --profile laptop --input-stdin < confirmed-creation.json
```

Every command also accepts the existing authenticated `--url` target or private
`--cli-dir`. Catalog administration uses the running server. Source preview input
is `{revision,source:{url,catalogId,publicKeys,enabled,development}}`, or
`source:null` to remove the active source. `publicKeys` holds one or two canonical
unpadded base64url **DER-SPKI Ed25519 public keys**. The preview returns full
fingerprints and a confirmation digest; `source-set` requires that exact
`confirmation` beside the unchanged input and current revision. URL/key changes,
disabling and removal/re-addition preserve the same catalog's identity/history.

Catalog selection uses `{origin,providerId,revision,digest}` from `catalog list`.
Creation adds `setupId,name,network,allowPlaintextCredentials,acknowledgeStale,
account,resource` and, where required, a protected-input `secret`.
`create-preview` resolves the exact target/protocol/auth and account/resource
choices; `create` adds its returned `confirmation`. Source text cannot grant
internal network permission, plaintext credential acceptance or Access Group
access. OAuth app registration and human consent still use the existing upstream
OAuth journey. Account/resource labels remain unverified Owner decisions.

A local import receives a fresh installation-generated UUID and revision 1.
Editing requires that existing UUID/current revision and another complete file;
forking pins the complete parent snapshot and provenance. Withdrawal input is
`{providerId,revision}`. Files are strict UTF-8 JSON, at most 8 MiB overall, with
D5's 4 MiB embedded OpenAPI limit and bounded metadata. Imported files are never
watched, and a local definition cannot enable unsupported adapters or scripts.

Signed refresh runs independently of app upgrades, with durable six-hour checks
and up to five minutes of jitter. Manual checks coalesce and are limited to one
per minute. Failed/expired checks keep the last verified supported choices;
source status and stale markers remain visible. Creating from a stale cached
revision requires explicit `acknowledgeStale:true`. Untrusted, ambiguous or
rolled-back snapshots never replace the committed cache; identifiable unsupported
entries are quarantined. Fresh verification under the current pinned keys is
required after a key removal invalidates the cached signature.

A catalog refresh never retargets or changes credentials/grants for an existing
Connection. Connection receipts add `catalog.applied` provenance and a separate
`catalog.pending` identity; manual Connections have `catalog:null` and are never
adopted by matching names. Active setup instructions stay pinned. Existing
Connection update review/application belongs to #27. Offline catalog availability
does not promise that a separate provider network/authentication service works.

Production catalog URLs use HTTPS/public addresses with ordinary certificate
verification, DNS pinning, no redirects, credentials, query or fragment. The
explicit `serve --dev-catalog` seam permits only a literal-loopback listener,
installation origin and source and prints a development label. It is for
controlled verification, not a production publisher. Refresh does not fetch
embedded Provider/documentation URLs or send Owner/consumer/provider credentials.
See the [catalog contract](docs/design/catalog-contract.md) and
[T17 delivery evidence](docs/design/t17-delivery.md) for formats and boundaries.

### Slack

Choose **Connections → Add connection → Slack** for user-only OAuth through
Slack's regular Web API. When the deployment provides a [shared Slack app](docs/design/slack-web-api-contract.md#deployment-configured-slack-app), sign in to Slack and confirm the workspace and account you selected.

For operator-provided registration, create a Slack app with the [required User Token Scopes](docs/design/slack-web-api-contract.md#read-projection),
register the exact HTTPS callback shown in Patchbay, and enable PKCE. Save the Client ID, authorize the intended
workspace/user in your browser, then confirm the returned grant. No client CLI
or server browser is required.

Register the app in a workspace that allows you to create apps. For other workspaces, enable app
distribution where Slack permits it; ordinary members can authorize if their
workspace allows apps, while restricted workspaces may require administrator
approval. Each workspace/user uses a separate named Connection and grant.
PKCE apps have a 30-day refresh-token lifetime; reconnect when Slack requires it.

The six tools read identity, channels/DMs, history, threads, search and user info
as the connected user. Access Groups restrict tools; there is no channel
allowlist. The setup requests no write permissions. See the
[Web API contract](docs/design/slack-web-api-contract.md) for scope, rate-limit,
distribution and real-account acceptance limits.

**Other Slack setup methods** retains existing browser-session imports and the
hosted MCP alternative. Hosted MCP needs an eligible internal or Marketplace app
and its client ID/secret. Existing Connections retain their saved setup.

The opt-in real Bank Data check uses an operator-authorized retained installation solely as a read-only source for exact-bound encrypted credentials: `PATCHBAY_REAL_BANK_DATA_DIR="$HOME/.patchbay" pnpm --filter @patchbay/cli test real-bank-data.spec.ts --workers=1`. It creates and disposes a separate controlled installation and enrolled Selected-only consumer, performs safe real reads, and never edits financial records or grants access to existing consumers. Ordinary test runs skip this external prerequisite.
