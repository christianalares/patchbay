# SQLite to PostgreSQL cutover

Historical rehearsal. [ADR 0039](../adr/0039-retire-sqlite.md) retired the planned home cutover and this procedure.

This procedure implements [#93](https://github.com/christianalares/patchbay/issues/93) for a stopped collaborative SQLite installation. The rehearsal uses an isolated fixture and leaves the selected home cutover to [#82](https://github.com/christianalares/patchbay/issues/82).

## Supported source

The verified SQLite source is the assembled Patchbay `0.1.0` macOS arm64 release from [`cca57d526b3f81f56bb5ddaea2985d91bf9898b0`](https://github.com/christianalares/patchbay/commit/cca57d526b3f81f56bb5ddaea2985d91bf9898b0). It has the exact 37-entry SQLite migration history through `0036_workspace-credential-provenance`. The version number alone does not identify the source profile. Export with that release's stopped CLI to create a version 1 encrypted backup with a matching installation key and published marker.

The source must already use collaborative identity with verified GitHub Users. The migration carries Personal and Shared Workspaces, membership and roles, Connection Grants, shortcut names and prefixes, and observed tools and classifications. Connections must fit the PostgreSQL Remote MCP profile. It supports public HTTPS endpoints with no upstream credential or one static bearer or custom header credential. The static ciphertext, installation key, binding fields, revisions and Shared Workspace credential provenance carry over together. The rehearsal used a Shared Workspace with its founding Owner, a Connection with a fixture bearer credential, a human Client Authorization, and a grant selecting its fixture tool. Roster histories from the ordinary invitation flow are outside this profile because SQLite retains the invitation even after acceptance.

Archived Client Authorizations become inactive. Old sessions and OAuth protocol records, setup proofs and the old Installation Operator binding become retired history. The destination retains applicable throttling state. The only SQLite catalog data the conversion permits is a cache of the release's bundled definitions with otherwise default catalog state. The conversion refuses populated source data outside the target profile, including legacy Owner and Access Group state, provider OAuth setups, Credential Scopes, OpenAPI or native adapters, Bots, invitation history, Activity, configured catalogs, and earlier recovery state. It will also refuse incompatible schemas, invalid credential bindings and data outside the [PostgreSQL recovery limits](backup-restore-contract.md#postgresql-backup-and-recovery). Keep the complete SQLite backup for recovery of these source profiles.

## Prepare and convert

1. Record the source CLI release, private data directory, supervisor settings, dashboard origin, GitHub callback, and canonical human MCP resource URL. Rehearse with an isolated recoverable SQLite installation that matches the supported profile. Stop the source and prevent its supervisor from restarting it during cutover. Keep its directory, release and configuration available for rollback.
2. Reserve a separate, pre-created empty PostgreSQL database for Patchbay. Use a direct or session-affine connection and exclude other writers while restoring. Choose a new absent absolute data directory under an owned mode `0700` parent. Use distinct source and target paths. Supply the DSN through private configuration and keep the backup secret separately in a private file or enter it at the CLI prompt.
3. Export the stopped source with `PATCHBAY_DATABASE_URL` unset. Restore to the target with `PATCHBAY_DATABASE_URL` explicitly set and `--from-sqlite`. Set `--origin` to the destination dashboard origin. Keep the archive and private restore report under the same custody as the installation key.

```sh
env -u PATCHBAY_DATABASE_URL "$SOURCE_PATCHBAY" backup export \
  --data-dir "$SOURCE_DATA_DIR" --origin "$SOURCE_DASHBOARD_ORIGIN" \
  --output "$BACKUP_FILE" --backup-secret-file "$BACKUP_SECRET_FILE"

PATCHBAY_DATABASE_URL="$TARGET_DATABASE_URL" "$TARGET_PATCHBAY" backup restore \
  --from-sqlite --input "$BACKUP_FILE" --data-dir "$TARGET_DATA_DIR" \
  --origin "$TARGET_DASHBOARD_ORIGIN" --backup-secret-file "$BACKUP_SECRET_FILE" --yes
```

The CLI authenticates and validates the SQLite archive in private staging and imports checked records through the PostgreSQL restore path. The target gets the shipped PostgreSQL schema and an authenticated publication record matching its fresh authority epoch. Export and conversion leave the original data directory available for restart. Neither operation calls the upstream.

## Verify the PostgreSQL installation

1. While the target is stopped, select its database and data directory for each operation. Inspect the private report. Use `backup review-workspace --data-dir "$TARGET_DATA_DIR" --workspace "$WORKSPACE_ID"` to inspect each Shared Workspace's archived roster and grants. Repeat for the same Workspace with its `--acknowledge DIGEST` after accepting that snapshot. Issue a fresh code with `operator setup --data-dir "$TARGET_DATA_DIR"`.
2. Start the target with the same `PATCHBAY_DATABASE_URL` and `--data-dir "$TARGET_DATA_DIR"`. Configure the supervisor, proxy, `--origin`, and any separate `--mcp-origin` and `--mcp-port` together. Verify the GitHub OAuth App uses the exact dashboard callback `<dashboard-origin>/api/auth/callback/github`. Open `/setup`, sign in with the verified GitHub account, and explicitly confirm the Installation Operator. Confirm the installation ID and creation time match the source. The Operator binding confers no Workspace role.
3. Sign in as the appropriate retained GitHub User. For each Connection, have its Personal owner or a Shared Workspace Owner or Admin confirm the archived binding and successfully refresh its tools. Review that the Workspace, Connection and expected tool IDs and grants match the source. Old browser sessions, access tokens and refresh tokens cannot authorize the destination, even when its origins are unchanged.
4. Register each affected client again with the exact destination MCP resource URL. Complete fresh verified User sign-in and client consent for the intended Workspaces. Verify a permitted tool call reaches the expected upstream account with the saved credential. Use a controlled fixture for the rehearsal. Confirm the destination still works after stopping and restarting it with the same database and directory.

## Recover from interruption

- **Before the PostgreSQL commit.** A handled failure rolls back the destination transaction. Leave the target stopped. Restart the SQLite source with its original release, data directory, dashboard and MCP origins, and `PATCHBAY_DATABASE_URL` unset. Point the supervisor and proxy at the source. Verify its identity and an allowed call with an unexpired source Client Authorization. This is an ordinary restart of the untouched source. When you retry the cutover, stop the source again and verify the target database is empty and the target directory absent.
- **Commit or publication uncertain.** PostgreSQL commit and directory publication are distinct durable steps. Keep the selected database and both reported paths private and stopped. Follow [PostgreSQL staged recovery](backup-restore-contract.md#postgresql-backup-and-recovery) with the exact matching database and files. Use another empty database and absent directory if retrying an uncertain outcome. Never clear a database or overwrite a directory to make a retry succeed.
- **Published before client traffic.** You can keep PostgreSQL stopped and switch the supervisor and proxy back to the original SQLite configuration. Target-side recovery and verification changes stay with PostgreSQL. Capture a fresh stopped SQLite backup before another cutover if the resumed source has changed.
- **After destination writes or upstream effects.** Stopping the destination before routing back to SQLite avoids serving two copies. The source resumes its own policy, authorization and data as of its last stop. Destination writes, revocations and external tool effects require an operator decision and separate reconciliation. Restarting SQLite neither transfers destination changes nor reverses provider effects. The rehearsal verifies pre-commit recovery and does not attempt reconciliation.

## Rehearsal

The public CLI, dashboard and MCP regression lives in [postgres-restore.spec.ts](../../apps/cli/tests/postgres-restore.spec.ts). Set `PATCHBAY_TEST_POSTGRES_BIN` to a PostgreSQL bin directory and `PATCHBAY_TEST_SQLITE_CUTOVER_LAUNCHER` to the retained release's `bin/patchbay`. Run `pnpm test:focused postgres-restore.spec.ts --grep 'stopped SQLite backup'`. The fixture interrupts the target before commit, restarts the original source and calls the fixture with its original Client Authorization. It then stops the source again and completes recovery and a credential-backed call on the destination. The packaged target can run the same test by setting `PATCHBAY_TEST_CLI` to its `apps/cli/dist/main.js`.
