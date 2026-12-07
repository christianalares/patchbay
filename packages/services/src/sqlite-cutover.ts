import { closeSync, openSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type Database from 'better-sqlite3'
import { catalogSeed } from './catalog-seed.js'
import { emptyCatalog } from './catalog-state.js'
import { canonical, digest } from './catalog-validation.js'
import { maxPostgresSnapshotRows, postgresSnapshotName } from './postgres-snapshot.js'
import { type PostgresSnapshotTable, postgresSnapshotRecords } from './postgres-snapshot-records.js'
import { restoreCatalogStateSchema } from './restore-domain.js'
import {
  maxPostgresSnapshotBytes,
  restoreFailure,
  restoreJson,
  unsupportedSqliteCutover,
} from './restore-format.js'
import { retiredBotTables } from './retired-bot-recovery.js'

// Released 0036_workspace-credential-provenance. The decoder verifies every journal checksum.
export const sqliteCutoverMigrationCount = 37

// The supported 0036 release seeded these earlier Provider Definitions.
const retainedBundledDefinitionDigests = [
  'sha256:ab055bae531b6b480d76516c8f23e430afe89cfd9ff4e37c87fb00872c849cc7', // Neon
  'sha256:1895a4006b8c51083be194b4e67c363718d6a062dca456aaef7d0a802cd64703', // Cloudflare
  'sha256:3869eb30700ec79454eb4465e7c68bb906d180a113bbfe4595e7a5df6fbf4f7f', // Gmail revision 1
]

const authDates = ['created_at', 'updated_at']
const transientAuthDates = [...authDates, 'expires_at']
const conversion: Partial<
  Record<PostgresSnapshotTable, { booleans?: string[]; dates?: string[]; json?: string[] }>
> = {
  collaborative_mode: { booleans: ['public_signup'] },
  collaborative_user: { booleans: ['email_verified'], dates: authDates },
  collaborative_account: { dates: authDates },
  collaborative_organization: { dates: ['created_at'] },
  collaborative_member: { dates: ['created_at'] },
  collaborative_session: { dates: transientAuthDates },
  collaborative_verification: { dates: transientAuthDates },
  connection: {
    booleans: [
      'allow_plaintext_credentials',
      'workspace_credential_paused',
      'oauth_refresh_pending',
    ],
    json: [
      'security_selections',
      'workspace_credential_provenance',
      'oauth_binding',
      'credential_scopes',
    ],
  },
  connection_tool: { booleans: ['available'] },
  member_connection_grant: { json: ['selections'] },
  user_client_authorization: { booleans: ['auto_include_shared_workspaces'] },
  user_client_workspace_access: { booleans: ['enabled'] },
}

function postgresRecord(table: PostgresSnapshotTable, row: Record<string, unknown>) {
  const columns = conversion[table]
  for (const column of columns?.booleans ?? []) {
    if (row[column] !== 0 && row[column] !== 1) {
      throw restoreFailure()
    }
    row[column] = row[column] === 1
  }
  for (const column of columns?.dates ?? []) {
    const value = row[column]
    if (typeof value !== 'number') {
      throw restoreFailure()
    }
    row[column] = new Date(value).toISOString()
  }
  for (const column of columns?.json ?? []) {
    const value = row[column]
    if (value !== null) {
      if (typeof value !== 'string') {
        throw restoreFailure()
      }
      row[column] = restoreJson(Buffer.from(value))
    }
  }

  return row
}

function requireOnlyBundledCatalogCache(database: Database.Database) {
  const cached = database.prepare('SELECT value FROM catalog_state').pluck().get()

  if (cached === undefined) {
    return
  }

  if (typeof cached !== 'string') {
    throw restoreFailure()
  }

  const state = restoreCatalogStateSchema.parse(restoreJson(Buffer.from(cached)))
  const seed = new Set([
    ...retainedBundledDefinitionDigests,
    ...catalogSeed.definitions.map((definition) => digest(canonical(definition))),
  ])
  if (
    canonical({ ...state, bundled: {} }) !== canonical(emptyCatalog()) ||
    Object.values(state.bundled).some((provider) => {
      return (
        provider.provenance.kind !== 'bundled' ||
        provider.provenance.release !== catalogSeed.release ||
        provider.status !== 'compatible' ||
        !provider.definition ||
        !seed.has(digest(provider.definitionJson))
      )
    })
  ) {
    throw unsupportedSqliteCutover()
  }
}

export function writeSqliteCutoverSnapshot(database: Database.Database, stage: string) {
  const retired = new Set<string>(retiredBotTables)
  const names = (Object.keys(postgresSnapshotRecords) as PostgresSnapshotTable[]).filter(
    (name) => !retired.has(name),
  )
  // Keep the accepted conversion profile independent of PostgreSQL-only backup changes.
  const excluded = new Set([
    'restore_state',
    'restore_history',
    'collaborative_invitation',
    'workspace_invitation_consent',
    'account_invitation',
  ])
  const copied = new Set<string>(names.filter((name) => !excluded.has(name)))
  const tables = database
    .prepare<[], { name: string }>("SELECT name FROM sqlite_schema WHERE type = 'table'")
    .all()

  // The authenticated decoder matched sqlite_schema against the release before calling here.
  // Refuse populated tables without a supported destination, including prior recovery state.
  requireOnlyBundledCatalogCache(database)
  for (const { name } of tables) {
    if (
      name !== '__drizzle_migrations' &&
      name !== 'catalog_state' &&
      !copied.has(name) &&
      database.prepare(`SELECT 1 FROM "${name}" LIMIT 1`).get()
    ) {
      throw unsupportedSqliteCutover()
    }
  }

  const file = openSync(join(stage, postgresSnapshotName), 'wx', 0o600)
  let bytes = 0
  let rows = 0
  function write(value: string) {
    bytes += Buffer.byteLength(value)
    if (bytes > maxPostgresSnapshotBytes) {
      throw unsupportedSqliteCutover()
    }
    writeFileSync(file, value)
  }

  try {
    write('{')
    for (const [index, name] of names.entries()) {
      write(`${index === 0 ? '' : ','}"${name}":[`)
      if (copied.has(name)) {
        let separator = ''
        const records = database.prepare<[], Record<string, unknown>>(`SELECT * FROM "${name}"`)
        for (const value of records.iterate()) {
          rows++

          if (rows > maxPostgresSnapshotRows) {
            throw unsupportedSqliteCutover()
          }

          write(`${separator}${JSON.stringify(postgresRecord(name, value))}`)
          separator = ','
        }
      }
      write(']')
    }
    write('}')
  } finally {
    closeSync(file)
  }
}
