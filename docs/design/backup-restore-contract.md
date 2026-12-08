# Encrypted installation backup and recovery

The Installation Operator exports and restores a PostgreSQL installation through
the stopped CLI. [ADR 0039](../adr/0039-retire-sqlite.md) establishes the current
storage and backup scope.

## PostgreSQL backup and recovery

Stop every Patchbay process using the database before export or Workspace
review. Leave PostgreSQL running. Supply the same `DATABASE_URL` and
`AUTH_SECRET` as the server. Patchbay holds an exclusive PostgreSQL session lock,
verifies the key and migration history, and captures a logical snapshot in a
read-only repeatable-read transaction. The target database must be dedicated
to Patchbay and reachable through a direct or session-affine connection.

Choose a new, private output file. Use the hidden passphrase prompt, stdin, or
an owned, single-link mode-0600 secret file in private storage. Save the backup
passphrase separately. Stdin and file inputs preserve spaces and strip one
terminal line ending. No export or restore retries an effect at the provider.

On restore, point `DATABASE_URL` at a separate, pre-created empty database.
Supply the original `AUTH_SECRET` and choose a new absolute `--data-dir` under
an owned private parent. Restore validates the archive and Connection bindings
before creating the PostgreSQL schema. It gives the recovered installation
fresh authority and publishes the recovery report, key, and authenticated
publication record in the selected directory. The running app uses the
database URL and secret. Keep the report and archive files private.

## Encrypted container version 2

The header starts with `PBYBKUP` and NUL, followed by big-endian 16-bit version
`2` and suite `1`, a 16-byte scrypt salt, a 12-byte AES-GCM nonce, and an
unsigned 64-bit ciphertext length. The 48-byte header is authenticated as
additional data. Exactly one 16-byte authentication tag follows the ciphertext.
Each export uses fresh salt and nonce. The derivation is scrypt with
`N=131072`, `r=8`, `p=1`, and `maxmem=268435456`. Restore rejects an unsupported
header version or suite before key derivation.

The authenticated plaintext starts with a four-byte manifest length, followed by
strict JSON and exactly three components in order. These are the 32-byte
installation key, the publication record (at most 4 KiB), and the logical
PostgreSQL JSON snapshot (at most 32 MiB and 50,000 rows plus the recovery report).
The manifest identifies PostgreSQL, the installation and origin, export time,
the exact applied prefix of the shipped migration history, and component
lengths and hashes. Restore validates the header and total size before deriving
the key. It uses private staging and authenticates the complete ciphertext
before parsing the contents. The archive cannot select file paths or supply
SQL. Export and restore operations have a 180-second deadline.

## Fresh authority and repair report

Restore keeps supported Users, Workspaces, Connections, Member Connection
Grants, observations and applicable throttle state. It preserves applicable
binding evidence and validates historical PostgreSQL schemas and records
through the shipped migrations. Older archived Bot records are validated and
discarded from the restored installation. The existing
[Client grant cutover rules](client-grants-cutover-contract.md#older-backups)
apply to historical PostgreSQL archives.

Restore generates a random new authority epoch. Archived browser sessions,
Operator proofs, pending invitations, OAuth protocol records and Client
Authorizations stay out of active authority. Use a fresh Operator setup proof
to claim the recovered installation. Acknowledge each Shared Workspace's
archived policy with `patchbay backup review-workspace --workspace ID` and its
exact digest. Workspace managers review each recovered Connection. Verify a
static credential with a tool refresh. Give fresh provider consent for OAuth
Connections and refresh tools before use. Then register and authorize Clients
again through OAuth. Restore invokes no provider tool and cannot reverse an
external effect or regain provider consent.

## Durable publication and interrupted restore

PostgreSQL commit and publication of the private directory are separate durable
steps. The CLI writes and syncs the complete private staging directory and
syncs the parent before committing the database. It then renames that stage
to the new destination and syncs the parent. It holds exclusive PostgreSQL
ownership through publication. A handled failure before the commit boundary
rolls back the target. From that boundary on, uncertainty preserves the selected
database and both reported paths for inspection. Hard interruption can leave a
private sibling directory named `.patchbay-restore-*`. Treat all staged files
as private. Retry with another empty database and absent directory when needed.

To inspect an uncertain restore, keep the source stopped. Verify the selected
target against the original `AUTH_SECRET` and the installation identity in
the private report. Inspect both reported directory paths. If the matching
stage remains and the final path is absent, move the complete directory only
with Patchbay stopped, within the same private parent. Preserve any existing
destination. Startup derives live installation state from the selected database
and never searches for recovery files.

See [Docker operations](../operations/docker.md#back-up-and-restore) for a
concrete export and restore procedure.
