# Patchbay

Patchbay is a self-hosted MCP toolbox for named external-service Connections, shared through live Access Group policies. One server will provide a browser dashboard, management endpoints, and an MCP interface, with CLI administration.

The runnable workspace starts one durable installation, creates its single Owner through local CLI or private-code browser setup, protects dashboard/management access with persisted password sessions, recovers Owner access through the stopped-server local CLI, and manages named remote MCP Connections in the dashboard and authenticated stopped-server CLI. Consumer MCP/OAuth, remote CLI credentials, native service control, and container packaging follow their published issues.

## Run locally

Use Node.js 24.15–24.x (development patch in `.node-version`) and pnpm 12.6.0.

```sh
pnpm install --frozen-lockfile
pnpm build
# Run setup while the server is stopped; the password prompt has no echo.
pnpm patchbay owner setup --data-dir "$HOME/.patchbay"
pnpm patchbay serve --data-dir "$HOME/.patchbay" --port 3000
```

Open [localhost:3000/login](http://localhost:3000/login) and sign in with the Owner identifier/password. The public installation status remains at `/`. In another terminal:

```sh
pnpm patchbay status --url http://localhost:3000
pnpm patchbay status --url http://localhost:3000 --json
pnpm patchbay --help
```

Stop the foreground server with Ctrl-C. Starting with the same directory preserves its identity, creation time, and key. Defaults and failure/recovery behavior are defined in the [installation contract](docs/design/installation-contract.md).

Flags override `PATCHBAY_DATA_DIR`, `PATCHBAY_HOST`, `PATCHBAY_PORT`, and `PATCHBAY_ORIGIN`. A non-loopback bind requires an explicit origin, for example `--host 0.0.0.0 --origin https://patchbay.example`. The operator supplies network exposure and HTTPS. Use one active server per private, durable data directory; retain SQLite, its installation key, and `installation-state.json` together. An incomplete established installation fails with recovery guidance; restore matching state from backup before restarting.

For browser setup, replace terminal setup with the following stopped-server command, then start the server and open its configured origin at `/setup`:

```sh
pnpm patchbay owner bootstrap --data-dir "$HOME/.patchbay" --output "$HOME/patchbay-setup-code"
```

The output path must be new; the code is written privately, expires after 15 minutes, and works once. Enter it in the setup form, then sign in. For unattended terminal setup, use `--identifier EMAIL --password-stdin` and supply the password through stdin; never put passwords or setup codes in arguments, URLs, or ordinary JSON output. Repeat setup is rejected. See the [Owner access contract](docs/design/owner-access-contract.md) and [T2 delivery record](docs/design/t2-delivery.md) for security boundaries and verification.

To recover lost Owner access, stop the server or its supervisor, then run the local CLI as the installation’s owning OS account:

```sh
pnpm patchbay owner recover --data-dir "$HOME/.patchbay"
```

The terminal offers the existing identifier and a hidden new-password prompt, and warns that every Owner session and Management Credential will be revoked. Restart with the same directory and sign in at `/login` with the replacement credentials. For unattended recovery, supply `--yes --password-stdin`; optionally select `--identifier EMAIL` and `--json`. Passwords are never arguments or environment inputs. Recovery requires the matching database/key, rejects remote URLs/profiles and a running server, and issues no session/token. A missing Owner requires setup; a lost installation key requires matching complete backup state. See the [T3 delivery record](docs/design/t3-delivery.md).

## Verify and assemble

```sh
pnpm exec playwright install chromium
pnpm typecheck
pnpm lint
pnpm test
pnpm release
```

`pnpm test` builds the workspace and runs real CLI/HTTP/browser integration tests with temporary durable state, followed by a fresh-install build-cache regression. `pnpm test:build-cache` runs that regression alone; it checks the public Owner journey on cold builds and restored builds. Workspace linking and cache requirements are defined in the [architecture guide](docs/agents/architecture.md#organize-by-responsibility). `pnpm test:installation --grep 'a restart'` runs a targeted test against an existing build.

`pnpm release` assembles `release/patchbay-0.1.0-<os>-<arch>/` and a matching `.tar.gz`, including `bin/patchbay`, the server, dashboard assets, migrations, and production dependencies. Assembly replaces the generated artifact for that version/platform. Keep installation data outside `release/`. Extract and keep the entire directory together; Node is required, pnpm is not required at runtime. Assemble on the target OS/architecture for the native SQLite dependency. Only the recorded macOS arm64 host has been verified so far; Linux/x64, native service, Docker, and cloud acceptance remain separate gates.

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

Create input has `password` and `connection` members. Connection settings are `name`, `providerName`, `endpoint`, `network` (`public`/`internal`), `allowPlaintextCredentials` (boolean), `protocolVersion`, and `credential`. The credential is `{ "type": "none" }`, `{ "type": "bearer", "secret": "…" }`, or `{ "type": "header", "headerName": "X-API-Key", "secret": "…" }`. Edit uses the same shape with the current `connection.revision`; omit `secret` to retain it. List/inspect/probe take `{ "password": "…" }`; removal also takes the current top-level `revision`. Success JSON goes to stdout; safe failure JSON goes to stderr with a nonzero exit. Receipts never contain saved secrets. Restart the same installation to see changes in the dashboard. Authenticated online/remote CLI transport remains [#22](https://github.com/christianalares/patchbay/issues/22).
