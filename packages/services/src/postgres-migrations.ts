import { fileURLToPath } from 'node:url'
import { restoreReportSchema } from '@patchbay/contracts'
import { eq, sql } from 'drizzle-orm'
import { type MigrationMeta, readMigrationFiles } from 'drizzle-orm/migrator'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { clientGrantCutoverMigrationId, incompatibleState } from './migrations.js'

import { restoreState } from './postgres-schema.js'
import { discardBotRecoveryEvidence } from './retired-bot-recovery.js'

const botRetirementMigrationId = 1796661479104
const migrationsFolder = fileURLToPath(new URL('../drizzle-postgres', import.meta.url))

export function hasPostgresRecoverySchema(appliedMigrations: number) {
  // Migration 0002, after the two collaborative installation migrations.
  return appliedMigrations >= 3
}

export function hasPostgresOpenapiSchema(appliedMigrations: number) {
  return appliedMigrations >= 6
}

export function hasPostgresProviderOAuth(appliedMigrations: number) {
  return appliedMigrations >= 7
}

export function hasLegacyPostgresBots(appliedMigrations: number) {
  return appliedMigrations >= 8 && appliedMigrations < 14
}

export function hasPostgresClientDismissal(appliedMigrations: number) {
  return appliedMigrations >= 9
}

export function hasPostgresBotTokenSuffix(appliedMigrations: number) {
  return appliedMigrations >= 10
}

export function hasPostgresClientConnectionGrants(appliedMigrations: number) {
  return appliedMigrations >= 12
}

export function postgresMigrations() {
  return readMigrationFiles({ migrationsFolder })
}

export function postgresMigrationIdentity(migration: MigrationMeta) {
  return { id: migration.folderMillis, checksum: migration.hash }
}

export async function createPostgresJournal(db: NodePgDatabase, acceptExistingSchema = false) {
  await db.execute(
    acceptExistingSchema ? sql`CREATE SCHEMA IF NOT EXISTS drizzle` : sql`CREATE SCHEMA drizzle`,
  )
  await db.execute(sql`
    CREATE TABLE drizzle.__drizzle_migrations (
      id serial PRIMARY KEY,
      hash text NOT NULL,
      created_at bigint NOT NULL
    )
  `)
}

export async function applyPostgresMigrations(
  db: NodePgDatabase,
  migrations: readonly MigrationMeta[],
  convertClientGrants?: (tx: NodePgDatabase) => Promise<void>,
) {
  // DDL and journal entries belong to the caller's owning transaction.
  for (const migration of migrations) {
    for (const statement of migration.sql) {
      await db.execute(sql.raw(statement))
    }

    if (migration.folderMillis === clientGrantCutoverMigrationId) {
      await convertClientGrants?.(db)
    }
    if (migration.folderMillis === botRetirementMigrationId) {
      const [saved] = await db.select().from(restoreState)
      if (saved) {
        const report = restoreReportSchema.parse(saved.value)
        if (discardBotRecoveryEvidence(report)) {
          await db
            .update(restoreState)
            .set({ value: report })
            .where(eq(restoreState.singleton, saved.singleton))
        }
      }
    }

    await db.execute(sql`
      INSERT INTO drizzle.__drizzle_migrations (hash, created_at)
      VALUES (${migration.hash}, ${migration.folderMillis})
    `)
  }
}

export async function verifyPostgresMigrations(
  db: NodePgDatabase,
  supported: readonly MigrationMeta[],
) {
  const { rows } = await db.execute<{ hash: string; created_at: string }>(
    sql`SELECT hash, created_at FROM drizzle.__drizzle_migrations ORDER BY id LIMIT ${supported.length + 1}`,
  )

  if (
    rows.length === 0 ||
    rows.some((row, index) => {
      const migration = supported[index]

      return (
        !migration ||
        row.hash !== migration.hash ||
        row.created_at !== String(migration.folderMillis)
      )
    })
  ) {
    throw incompatibleState()
  }

  return rows.length
}
