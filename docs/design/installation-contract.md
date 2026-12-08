# Installation and durability contract (D1)

[ADR 0039](../adr/0039-retire-sqlite.md) applies to serving, development, CI,
and packaged releases. The original D1 decision is recorded in
[#2](https://github.com/christianalares/patchbay/issues/2).

## Runtime and release assembly

Use Node.js 24 LTS (minimum 24.15), the exact patch in `.node-version`, and
the pinned pnpm workspace dependencies. The release includes the CLI, an
application server, the dashboard, PostgreSQL migrations, and production
dependencies. Resolve sidecars relative to the installed program. See
[Docker operations](../operations/docker.md) for supported image targets.

## Startup and configuration

Require `DATABASE_URL` with an explicit host, database and user. Require a stable
`AUTH_SECRET` of at least 32 bytes. Use direct or session-affine PostgreSQL
connections. Supply the GitHub OAuth App credentials for the advertised dashboard
origin. A fresh installation can show setup before the GitHub app is configured.

`patchbay serve` defaults to host `127.0.0.1` and port `7331`. Its advertised
origin defaults to that port on `localhost`. Override the address and origin with
the corresponding flags or `PATCHBAY_HOST`, `PATCHBAY_PORT`, and `PATCHBAY_ORIGIN`.
Use `--mcp-port` and `--mcp-origin` together for a dedicated MCP listener.
Set HTTPS origins for remote access. The explicit OAuth development flag is
limited to loopback HTTP.

Parse configuration, acquire the PostgreSQL lock, verify the key and migration
history, and open the services before admitting requests. Return readiness on
`/health/ready` and safe status on `/api/installation/status`. The CLI
`patchbay status` reads the live endpoint. On SIGINT or SIGTERM, stop accepting
connections and drain existing work for at most five seconds before closing
listeners and releasing storage.

## Durable storage and migrations

The database holds installation identity, operator setup, the key verifier,
authority epoch, and migration history. Patchbay derives its authentication
and credential keys from `AUTH_SECRET`. Use the same secret across app processes.
A 64-character hexadecimal secret supplies the original 32-byte installation
key directly. This preserves existing PostgreSQL credentials during a key
configuration upgrade. See [key custody and advisory locks](../adr/0035-share-postgres-configuration-across-app-processes.md).

Compatible servers hold shared PostgreSQL session advisory locks. Schema
upgrades and stopped maintenance require exclusive access. Sessions also
coordinate authorization changes and provider handoff across processes. Losing
a required session stops the runtime. Apply migrations transactionally before
readiness, and reject incompatible migration histories. Generate committed
PostgreSQL migrations with `pnpm --filter @patchbay/services db:generate:postgres`.

### Durable publication and incomplete state

Fresh PostgreSQL installation identity and schema are initialized in the same
database transaction. A mismatch between `AUTH_SECRET` and the established key
verifier fails startup. Backup export derives an authenticated publication
record from that existing database identity. Restore publishes a private
recovery directory separately from the database commit. See the
[PostgreSQL backup and recovery contract](backup-restore-contract.md#postgresql-backup-and-recovery)
for the publication boundary and recovery from interruption.

## Verification

Run the development and smoke checks using a temporary PostgreSQL installation
with `PATCHBAY_TEST_POSTGRES_BIN` set. Browser and CLI integration tests exercise
GitHub sign-in, Workspace grants, live MCP authorization, backup, and recovery
against controlled upstreams. Verify assembled archives and Docker images
through their packaged entry points.
