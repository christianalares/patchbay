import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { restoreStoppedWorkspaceReviewSchema } from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import Database from 'better-sqlite3'
import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { verifyInstallationKey } from './installation-key.js'
import { acquireInstallationLock } from './installation-lock.js'
import {
  incompleteState,
  publicationName,
  readPublication,
  verifyPublicationIdentity,
} from './installation-publication.js'
import { hasLegacySqliteBots } from './legacy-sqlite-bots.js'
import { verifyMigrationHistory } from './migrations.js'
import { inspectRestoredWorkspacePolicy } from './restore-workspace-policy.js'
import { collaborativeMode, installation, restoreState } from './schema.js'
import { prepareStorage } from './storage.js'

const migrationsFolder = fileURLToPath(new URL('../drizzle', import.meta.url))

export async function reviewStoppedWorkspace(directory: string, input: unknown) {
  const parsed = restoreStoppedWorkspaceReviewSchema.safeParse(input)

  if (!parsed.success) {
    throw new OperationError(
      'INPUT_INVALID',
      'Use backup review-workspace with a Shared Workspace ID and its exact optional acknowledgment digest.',
    )
  }

  if (!existsSync(directory)) {
    throw incompleteState()
  }

  const dataDir = prepareStorage(directory, { create: false })
  const databasePath = join(dataDir, 'patchbay.sqlite')
  const keyPath = join(dataDir, 'installation.key')
  const markerPath = join(dataDir, publicationName)

  if (![databasePath, keyPath, markerPath].every((path) => existsSync(path))) {
    throw incompleteState()
  }

  const release = await acquireInstallationLock(dataDir)
  let reader: Database.Database | undefined
  let writer: Database.Database | undefined
  try {
    if (statSync(keyPath).size !== 32 || statSync(markerPath).size > 4096) {
      throw incompleteState()
    }

    const key = readFileSync(keyPath)
    try {
      reader = new Database(databasePath, {
        readonly: true,
        fileMustExist: true,
      })
      reader.pragma('trusted_schema = OFF')
      const db = drizzle(reader)
      const migrations = verifyMigrationHistory(db, migrationsFolder)
      const identities = db
        .select({
          singleton: installation.singleton,
          installationId: installation.installationId,
          createdAt: installation.createdAt,
          keyVerifier: installation.keyVerifier,
        })
        .from(installation)
        .limit(2)
        .all()
      const identity = identities[0]

      if (identities.length !== 1 || identity?.singleton !== 1) {
        throw incompleteState()
      }

      verifyInstallationKey(key, identity.installationId, identity.keyVerifier)
      const marker = await readPublication(dataDir, key)

      if (marker?.phase !== 'published') {
        throw incompleteState()
      }

      verifyPublicationIdentity(marker, identity)
      const modeTable = db.get(
        sql`SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'collaborative_mode'`,
      )

      if (!modeTable || !db.select().from(collaborativeMode).get()) {
        throw new OperationError(
          'INSTALLATION_MODE',
          'This data directory belongs to an Owner installation. Choose a restored collaborative installation.',
        )
      }

      const { workspaceId, acknowledgment } = parsed.data
      const { receipt, index } = inspectRestoredWorkspacePolicy(
        db,
        hasLegacySqliteBots(migrations.length),
        workspaceId,
        acknowledgment,
      )

      if (receipt.installationId !== identity.installationId) {
        throw incompleteState()
      }

      if (acknowledgment !== undefined) {
        writer = new Database(databasePath, { fileMustExist: true })
        writer.pragma('trusted_schema = OFF')
        writer.pragma('synchronous = FULL')
        const path = `$.collaborative.workspaces[${index}]`
        const idPath = `${path}.id`
        const state = `${path}.state`
        const updated = drizzle(writer).run(sql`
          UPDATE ${restoreState}
          SET value = json_set(value, ${state}, 'reviewed')
          WHERE singleton = 1 AND json_extract(value, ${idPath}) = ${workspaceId}
            AND json_extract(value, ${state}) = 'review-required'
        `)

        if (updated.changes !== 1) {
          throw incompleteState()
        }
      }

      return receipt
    } finally {
      key.fill(0)
    }
  } finally {
    try {
      writer?.close()
    } finally {
      try {
        reader?.close()
      } finally {
        release()
      }
    }
  }
}
