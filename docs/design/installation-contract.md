# Installation and durability contract (D1)

Status: accepted for [#2](https://github.com/christianalares/patchbay/issues/2), 2026-10-23. Runtime/build choices are implementer decisions within the accepted stack. The owner explicitly approved private data-directory key custody and the per-user LaunchAgent lifecycle in this implementation session. This contract does not claim packaging or lifecycle verification.

## Runtime and release assembly

Use Node.js 24 LTS, minimum 24.15, with the exact development/CI patch pinned in `.node-version`. Start with macOS 14+ arm64/x64 and Linux glibc arm64/x64; Windows, musl/Alpine, and native Linux service management are outside the initial support target. A support target still needs its platform release check; local macOS execution proves only the tested host.

Pin pnpm and dependencies in the workspace and lockfile. Keep `apps/server`, `apps/cli`, `packages/services`, and `packages/contracts`. Build one Node server containing TanStack Start and the Hono transport; the CLI starts that server as a child process and forwards lifecycle signals. Applications do not import each other as libraries. Shared services and browser-safe contracts are the dependency boundary.

The release unit is a versioned directory/archive containing the CLI, server bundle, dashboard assets, migrations, and matching production dependencies. Resolve sidecars relative to the installed program, never the caller's working directory. Native SQLite dependencies must be installed/built for the target Node ABI, OS, and architecture. Do not claim a standalone universal executable. Native archives and Debian/glibc Docker images target arm64/x64, using the same foreground entry point; image/Compose implementation and platform verification belong to #34. Publishing destinations remain unset.

## Startup and configuration

`patchbay serve [--data-dir PATH] [--host HOST] [--port PORT] [--origin URL]` runs in the foreground. Flags override `PATCHBAY_DATA_DIR`, `PATCHBAY_HOST`, `PATCHBAY_PORT`, and `PATCHBAY_ORIGIN`. Defaults: `~/.patchbay`, `127.0.0.1`, port `7331`; the default advertised origin is `http://localhost:7331`. When using another port, derive its localhost origin. A non-loopback bind does not require an explicit advertised origin. Owner access follows the request address under the [Owner origin/proxy rules](owner-access-contract.md#origin-proxy-and-browser-request-boundaries); `--origin` advertises the stable consumer OAuth identity and does not allowlist dashboard hosts. Accept only an HTTP(S) origin with no credentials, path, query, or fragment. Remote HTTP is an operator exposure choice; recommend TLS outside loopback.

Parse configuration once before acquiring installation resources. Resolve relative data paths once, at invocation. No scattered environment reads. Unknown flags, invalid ports/origins, unwritable storage, incompatible/corrupt state, missing key material, and occupied ports fail with a safe error code, actionable guidance, and nonzero exit. Do not echo raw values or underlying errors that could contain secrets.

After acquiring the required storage locks, verify key/state compatibility, apply committed migrations, open shared services, then listen. Readiness is available only after all startup work succeeds. `GET /health/ready` returns `{ "ready": true }`; `GET /api/installation/status` and `patchbay status [--url URL] [--json]` return the same safe public snapshot: readiness, setup state (`required` initially), stable installation ID, and creation time. No filesystem paths, credentials, key fingerprints, or auth state beyond setup readiness are exposed. Owner setup and protected management remain #3/#11; this snapshot grants no administration authority.

The legacy Owner dashboard at `/` displays that snapshot through a Start server function calling the shared service directly. The collaborative dashboard uses the [sign-in and setup landing pages](../agents/dashboard.md#everyday-workflows). The Hono endpoint adapts the same service. `status` reads the live server and never opens or migrates its database. It fails clearly when the server is unavailable; JSON success goes to stdout and JSON failure to stderr.

On SIGINT or SIGTERM, stop accepting connections and allow existing HTTP requests up to five seconds to finish. Then terminate remaining HTTP connections, including clients that have not completed their request headers. Release installation resources and their locks only after the HTTP server closes. A stalled client must not indefinitely prevent shutdown or restart.

## Durable storage and migrations

SQLite remains the default during the [PostgreSQL port](../adr/0034-use-postgres-for-saas-and-self-hosting.md). Use stable `better-sqlite3` and Drizzle for SQLite. Keep `patchbay.sqlite`, SQLite WAL/SHM files, `installation.key`, and `installation-state.json` inside the data directory. Create the directory with mode 0700 and files with mode 0600. Reject symlinked storage files and insecure existing permissions. The data directory needs durable local storage with SQLite locking semantics. Shared replica volumes are unsupported.

Use SQLite WAL, foreign keys, a bounded busy timeout, and full synchronous durability. Commit generated SQL migrations and their Drizzle metadata; apply them before accepting requests, in transactions. Never use schema push at production startup. Refuse a database newer than the supported schema or with incompatible migration history; do not automatically downgrade, reset, or overwrite it. Publish first-initialization state using the ordered, durable publication protocol below. Under the installation lock, discard only authenticated unpublished initialization files after interruption; never rebuild an existing authoritative database. Failed startup leaves recoverable durable state and releases resources. Operators back up state before upgrades; the [D7 backup and restore contract](backup-restore-contract.md) defines snapshot/export/restore semantics for #31/#32.

Hold an exclusive transaction on a separate `installation-lock.sqlite` file for the full server lifetime; this keeps the process lock separate from application WAL transactions. A second server or offline local mutator fails before changing durable state, even if it selects a different port. Use kernel/process-lifetime locking so a crash does not require guessing whether a lock is stale. Local CLI management talks to the running server once authenticated management lands; offline recovery requires a stopped server and the same exclusive ownership boundary.

### Durable publication and incomplete state

`installation-state.json` is private durable installation metadata, required alongside the database and key in complete backups/restore work (#8/#31/#32). Version 1 contains `version: 1`, `phase` (`initializing` or `published`), the fixed `installationId` and `createdAt`, and a lowercase hex SHA-256 HMAC `verifier`. The HMAC uses the installation key over the UTF-8 JSON array `["patchbay.installation-state.v1", phase, installationId, createdAt]`. This separates its purpose from the database key verifier and binds phase and identity to the key. The file contains no key material and grants no management authority.

All publication runs under the lifetime installation lock, before readiness:

1. On a genuinely new directory, write and fsync the 32-byte key at `installation-key-initializing`, then fsync the directory so that key name is recoverable before a publication record exists.
2. Write/fsync an `initializing` record with a new, fixed identity to `installation-state-initializing.json`, rename it to `installation-state.json`, and fsync the directory. Publish the staged key to `installation.key` using file fsync, rename, and directory fsync. If interrupted before key publication, only the retained staged key that authenticates the initializing record may be promoted.
3. Build/migrate/insert the fixed identity at `installation-initializing.sqlite`. Checkpoint and close SQLite, fsync the file, rename it to `patchbay.sqlite`, and fsync the directory.
4. Atomically publish/fsync the `published` record through the same metadata staging path before listening. An interruption after the database rename is recoverable by validating its migration history, key, and fixed identity before upgrading the matching initializing record.

A published record with a missing database fails `STATE_INCOMPLETE`, with matching-state/complete-backup guidance, before creating a replacement database. Invalid, foreign, or identity-mismatched metadata also fails closed. A staged metadata file cannot override the authoritative record. Validate final/staged metadata with the same ownership, private permissions, regular-file, no-symlink, and single-link requirements as other storage. A genuine interrupted initialization may rebuild only its unpublished database and retains the identity from its authenticated initializing record.

For a previous release with no publication record, an existing valid database and matching key may upgrade in place: verify migration history and key before publishing metadata with the existing identity. A legacy key without a database is ambiguous between a prior established installation and interrupted first startup; fail `STATE_INCOMPLETE` and require matching recovery state rather than silently resetting it. A missing key for an existing database remains `KEY_UNAVAILABLE`, with no replacement key. Do not delete publication metadata as a recovery shortcut. Publication metadata is not a backup and cannot recover lost application data; the [D7 contract](backup-restore-contract.md) requires consistent matching database, key and publication state, with validation before fresh-directory publication and explicit authority reset.

### Opt-in PostgreSQL

Use `DATABASE_URL` with an explicit host, database and user, plus a stable `AUTH_SECRET` of at least 32 bytes. Use direct or session-affine PostgreSQL connections. The database holds the installation identity, key verifier, migration history and authority epoch. Startup verifies the secret against an established database before applying migrations. A fresh database initializes transactionally. Serve and stopped Operator commands need no local data directory. See [ADR 0035](../adr/0035-share-postgres-configuration-across-app-processes.md) for existing-key migration.

Servers with a matching schema can share a database. Each holds a shared lifetime advisory lock. Schema upgrades and stopped maintenance require exclusive access. Runtime sessions coordinate database operations and consumer authorization across processes. Losing a required session stops that runtime. Shared runtimes preserve the first recorded recovery origin, and stopped export accepts an explicit origin override.

Older installations selecting only `PATCHBAY_DATABASE_URL` retain their private directory, key, authenticated publication and exclusive lock. PostgreSQL publication version 1 includes `storage` and `authorityEpoch` in the HMAC. Both configurations use migrations in `packages/services/drizzle-postgres`. Generate changes with `pnpm --filter @patchbay/services db:generate:postgres`.

[#90](https://github.com/christianalares/patchbay/issues/90) covers foreground collaborative startup, first Installation Operator setup, GitHub sign-in, and Personal Workspace continuity. Configure `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, and the explicit dashboard origin per the [collaborative contract](collaborative-pilot-contract.md#github-sign-in-and-private-installation-authority). See the [development topology](development-topology.md) for selecting an isolated PostgreSQL or SQLite development installation.

[#91](https://github.com/christianalares/patchbay/issues/91) adds Shared Workspace creation, Remote MCP Connections with a fixed bearer or header credential, Member Connection Grants, and human Client Authorizations on PostgreSQL. Human clients use the existing same-origin or [dedicated MCP resource](development-topology.md). Connection credentials and issuer state persist across restart. Grant changes and revocation govern subsequent upstream handoffs. A call that already reached the provider may finish.

The PostgreSQL catalog offers all eleven bundled apps. GitHub and Supabase use their hosted MCP with a token. Cloudflare, Neon, Notion, and Railway use hosted MCP with browser OAuth, and Cloudflare also accepts a scoped API token. Gmail, Calendar, and Slack use projections of their official APIs. Slack supports a [deployment-configured OAuth app](slack-web-api-contract.md#deployment-configured-slack-app). Gmail offers a Read and write setup for sending and archiving alongside reads on a single Connection. Trigger.dev and Vercel use bundled OpenAPI with a scoped API key or token. OAuth Connections keep their own encrypted grants and app registration. Shared Workspace policy applies to tool discovery and invocation. [Google provider routes](provider-routes-contract.md#google-operation-and-json-subset)

Personal and Shared Workspace Bots use the [Bot token and Connection Grant rules](collaborative-pilot-contract.md#bot-token-lifetime) on PostgreSQL. Clients use Bot tokens at the dashboard origin's `/mcp`, including when the human MCP resource uses a dedicated origin. See [stopped PostgreSQL backup and recovery](backup-restore-contract.md#postgresql-backup-and-recovery) for restoring Bots and reissuing their tokens.

Shared Workspace Owners and Admins can remove members under the [collaborative offboarding rules](collaborative-pilot-contract.md#shared-connection-credential-ownership). Removal pauses Connections backed by the departing member and ends their affected pending invitations and provider authorization flows. Managers can repair supported OAuth and static Remote MCP Connections. Static OpenAPI Connections without a supported credential check stay paused.

Custom OpenAPI imports, arbitrary upstream OAuth setup, additional Credential Scopes, configured catalog sources, Connection Shortcuts, legacy Owner management, Workspace role changes, tool classification writes, and the optional Bot-only ingress listener remain outside the current PostgreSQL profile.

Run the PostgreSQL browser and CLI tests with `PATCHBAY_TEST_POSTGRES_BIN=/path/to/postgres/bin pnpm test:focused collaborative-identity.spec.ts --grep PostgreSQL`. Run the Connection, human MCP, and member offboarding journeys with `PATCHBAY_TEST_POSTGRES_BIN=/path/to/postgres/bin pnpm test:focused postgres-mcp.spec.ts postgres-offboarding.spec.ts`. These tests use temporary loopback PostgreSQL instances, controlled GitHub sign-in, and controlled upstreams for credential and dispatch checks.

## Key custody

For file-backed installations, generate a random 256-bit installation key once and keep it at `installation.key`, readable only by the service account. Future reversible credentials use authenticated encryption (AES-256-GCM with fresh nonces and record/purpose binding); the [D2 owner access contract](owner-access-contract.md) settles owner verifiers, sessions, and Management Credentials, while D3 settles consumer authorization. T1 establishes key custody and detects key/database mismatch; it stores no provider credentials.

Bind the database to the installation key using a verifier so a missing, corrupt, or wrong key fails closed. Never regenerate a key for an existing database. The key travels with the durable directory for local/container continuity and must be covered by encrypted export. There is no interactive unlock or external secret-store requirement. This permits unattended restart, but a person/process that can read both the database and key can decrypt stored credentials; host/volume security remains the operator's responsibility. Losing the key requires recovery from a complete backup.

## Native lifecycle

Implement a per-user macOS `launchd` LaunchAgent in #33. It starts at user login, survives terminal/SSH disconnection while that login session remains active, restarts after a process crash, stops at logout, and starts after reboot only once that user logs in. It does not promise availability before login. Sleep suspends availability. No root install or system LaunchDaemon is included in this contract.

Use the platform-selected service-manager boundary from [architecture](../agents/architecture.md#native-service-management). Unsupported native service commands fail before changing host configuration and recommend foreground execution with the host supervisor or Docker. Container/cloud hosting uses its own supervisor. Reboot/login acceptance remains #40; T1 implements foreground serving and orderly SIGINT/SIGTERM shutdown only.

## Examples and public verification seam

- `patchbay serve --data-dir /tmp/patchbay-example --port 4310`: initializes a new installation; dashboard and `patchbay status --url http://localhost:4310 --json` agree on `ready: true`, `setup: "required"`, ID, and creation time.
- Stop and restart using the same directory: ID, creation time, and key continuity remain stable.
- `patchbay serve --port banana`: configuration failure explaining the valid port range; no startup or durable writes.
- `patchbay serve --host 0.0.0.0` without an explicit origin: start normally; Owner setup/login uses the chosen request address. Configure an advertised HTTPS origin when exposing consumer OAuth.
- Missing/wrong key with an existing database: refuse startup, advise restoring the matching key/complete backup; no replacement key.
- Second process on the same directory: refuse startup, advise stopping the existing instance or selecting another directory.
- Busy port, incompatible migrations, or invalid storage: no readiness response and a nonzero CLI result with repair guidance.

T1's approved automated seam is the built CLI launching a real server against a temporary durable directory, Playwright loading the dashboard, and CLI/HTTP snapshots compared using known expectations. Restart and failure scenarios use that same process boundary. No internal service mocks or database queries as assertions. File damage/permission changes are external operator fault injection; observable outcomes are startup failure and preserved recovery state. There is no upstream integration in T1. Later slices add controlled upstream HTTP services. Release-target checks, real provider/client checks, subjective UI acceptance, and login/reboot acceptance remain separate.

## Evidence

Checked official sources on 2026-10-23:

- [Node release schedule](https://github.com/nodejs/Release#release-schedule): Node 24 is an LTS line; [Node 24 SQLite](https://nodejs.org/download/release/v24.20.0/docs/api/sqlite.html) is still a release-candidate API.
- [Node 24.21 HTTP shutdown](https://nodejs.org/download/release/v24.21.0/docs/api/http.html#servercloseallconnections): `close()` drains existing requests; after the grace period, `closeAllConnections()` terminates remaining HTTP connections. Call it after `close()` so new connections cannot race shutdown.
- [Drizzle SQLite drivers](https://orm.drizzle.team/docs/get-started-sqlite) and [migration application](https://orm.drizzle.team/docs/migrations): supported better-sqlite3 integration and committed migration workflow. Use the installed stable API rather than the docs' optional RC examples.
- [TanStack Start hosting](https://tanstack.com/start/latest/docs/framework/react/guide/hosting) and [server entry](https://tanstack.com/start/latest/docs/framework/react/guide/server-entry-point): one fetch-style application hosted by Node; exact build output is verified during T1.
- [Node 24.21 filesystem APIs](https://nodejs.org/download/release/v24.21.0/docs/api/fs.html#fswritefilesyncfile-data-options): `writeFileSync` with `flush` uses `fsyncSync`; publication separately fsyncs directory entries after renames. These are OS/device durability requests, not evidence of physical power-loss testing.
- [SQLite file locking](https://www.sqlite.org/lockingv3.html): exclusive database locks provide process-lifetime ownership without stale PID lock recovery.
- [Apple launchd guide](https://developer.apple.com/library/archive/documentation/MacOSX/Conceptual/BPSystemStartup/Chapters/CreatingLaunchdJobs.html): user agents run in a logged-in user session; daemon behavior is a different lifecycle choice.

Package APIs and exact versions will be recorded from the installed lockfile during T1. Evidence here establishes the decision basis, not release certification.
