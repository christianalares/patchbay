import { restoreReportSchema } from '@patchbay/contracts'
import { OperationError, tryCatch } from '@patchbay/utils'
import { DrizzleError, eq, sql } from 'drizzle-orm'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import {
  isConnectionShortcutNameConstraint,
  retainedConnectionShortcutNameConflict,
} from './connection-shortcut-name.js'

import { serializeRestoreReport } from './restore-format.js'
import { discardBotRecoveryEvidence } from './retired-bot-recovery.js'
import { restoreState } from './schema.js'

const botRetirementMigrationId = 1796661478648
export const clientGrantCutoverMigrationId = 1796652526230

// Keep the journal definition used by retained releases and archive validation.
export const sqliteMigrationJournal = `CREATE TABLE "__drizzle_migrations" (\n\t\t\t\tid SERIAL PRIMARY KEY,\n\t\t\t\thash text NOT NULL,\n\t\t\t\tcreated_at numeric\n\t\t\t)`

export async function migrateInstallation(
  db: BetterSQLite3Database,
  migrationsFolder: string,
  convertClientGrants?: (tx: BetterSQLite3Database) => void,
) {
  const migrations = readMigrationFiles({ migrationsFolder })
  const [error] = await tryCatch(() => {
    // The synchronous Drizzle migrator owns its transaction. Apply the same
    // release SQL and journal entries here so cutover can share the rollback.
    db.transaction(
      (tx) => {
        if (!tx.get(sql`SELECT 1 FROM sqlite_schema WHERE name = '__drizzle_migrations'`)) {
          tx.run(sql.raw(sqliteMigrationJournal))
        }

        const last = tx.get<{ created_at: number }>(
          sql`SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 1`,
        )

        for (const migration of migrations) {
          if (last && last.created_at >= migration.folderMillis) {
            continue
          }

          for (const statement of migration.sql) {
            tx.run(sql.raw(statement))
          }

          if (migration.folderMillis === clientGrantCutoverMigrationId) {
            convertClientGrants?.(tx)
          }
          if (migration.folderMillis === botRetirementMigrationId) {
            const saved = tx.select().from(restoreState).get()
            if (saved) {
              const report = restoreReportSchema.parse(saved.value)
              if (discardBotRecoveryEvidence(report)) {
                tx.update(restoreState)
                  .set({ value: sql`${serializeRestoreReport(report)}` })
                  .where(eq(restoreState.singleton, saved.singleton))
                  .run()
              }
            }
          }

          tx.run(sql`
          INSERT INTO __drizzle_migrations ("hash", "created_at")
          VALUES (${migration.hash}, ${migration.folderMillis})
        `)
        }
      },
      { behavior: 'immediate' },
    )
  })

  if (error) {
    if (error instanceof DrizzleError && isConnectionShortcutNameConstraint(error.cause)) {
      throw retainedConnectionShortcutNameConflict()
    }

    throw error
  }
}

export function verifyMigrationHistory(db: BetterSQLite3Database, migrationsFolder: string) {
  const supported = readMigrationFiles({ migrationsFolder })
  const applied = db.all(sql`SELECT hash, created_at FROM __drizzle_migrations ORDER BY created_at`)

  if (
    applied.length === 0 ||
    applied.length > supported.length ||
    applied.some((row, index) => {
      const migration = supported[index]

      return (
        !migration ||
        typeof row !== 'object' ||
        row === null ||
        !('hash' in row) ||
        !('created_at' in row) ||
        row.hash !== migration.hash ||
        row.created_at !== migration.folderMillis
      )
    })
  ) {
    throw incompatibleState()
  }

  return supported.slice(0, applied.length).map((migration) => {
    return {
      id: migration.folderMillis,
      checksum: migration.hash,
    }
  })
}

export function incompatibleState() {
  return new OperationError(
    'STATE_INCOMPATIBLE',
    'The database is corrupt or its migration history is newer, changed, or incomplete. Use the matching Patchbay release or restore a compatible complete backup; no downgrade or reset was attempted.',
  )
}
