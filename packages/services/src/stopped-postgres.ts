import { existsSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { OperationError } from '@patchbay/utils'
import { sql } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { verifyInstallationKey } from './installation-key.js'
import { acquireInstallationLock } from './installation-lock.js'
import {
  incompleteState,
  postgresPublication,
  publicationName,
  readPublication,
  serializePublication,
  verifyPublicationIdentity,
} from './installation-publication.js'
import { openPostgresDatabase, type PostgresDatabase } from './postgres-database.js'
import { postgresMigrations, verifyPostgresMigrations } from './postgres-migrations.js'
import { collaborativeMode, installation } from './postgres-schema.js'
import { assertPostgresSnapshotRelations } from './postgres-snapshot.js'
import { restoreFailure } from './restore-format.js'
import { prepareStorage } from './storage.js'

export async function openStoppedPostgres(
  directory: string,
  connectionString: string,
  signal: AbortSignal,
  environmentKey?: Buffer,
) {
  if (!environmentKey && !existsSync(directory)) {
    throw incompleteState()
  }
  const dataDir = environmentKey ? undefined : prepareStorage(directory, { create: false })
  const release = dataDir ? await acquireInstallationLock(dataDir) : undefined
  let key: Buffer | undefined
  let database: PostgresDatabase | undefined
  let opened = false

  async function close() {
    try {
      key?.fill(0)
      await database?.close()
    } finally {
      release?.()
    }
  }

  try {
    const storage = await openPostgresDatabase(connectionString, signal)
    database = storage
    const { publication, retainedKey, marker } = dataDir
      ? await fileMaterial(dataDir)
      : await storage.run(async (db) => {
          const [identity] = await db.select().from(installation).limit(1)
          if (!identity || !environmentKey) {
            throw incompleteState()
          }
          verifyInstallationKey(environmentKey, identity.installationId, identity.keyVerifier)
          const publication = postgresPublication(identity)
          return {
            publication,
            retainedKey: Buffer.from(environmentKey),
            marker: serializePublication(environmentKey, publication),
          }
        })
    key = retainedKey
    opened = true

    return {
      dataDir: dataDir ?? tmpdir(),
      database: storage,
      publication,
      marker,
      key: retainedKey,
      close,
      async verify(db: NodePgDatabase) {
        const {
          rows: [journal],
        } = await db.execute<{ regular: boolean }>(sql`
          SELECT relkind = 'r' AND relpersistence = 'p' AND NOT relrowsecurity
            AND NOT relhassubclass AND NOT relhasrules AS regular
          FROM pg_catalog.pg_class
          WHERE oid = pg_catalog.to_regclass('drizzle.__drizzle_migrations')
        `)
        if (!journal?.regular) {
          throw restoreFailure('BACKUP_INCOMPATIBLE')
        }
        const migrations = postgresMigrations()
        const applied = await verifyPostgresMigrations(db, migrations)
        await assertPostgresSnapshotRelations(db, applied)
        const identities = await db.select().from(installation).limit(2)
        const saved = identities[0]
        const [mode] = await db.select().from(collaborativeMode)

        if (
          !saved ||
          identities.length !== 1 ||
          saved.singleton !== 1 ||
          !mode ||
          saved.authorityEpoch !== publication.authorityEpoch
        ) {
          throw incompleteState()
        }
        verifyInstallationKey(retainedKey, saved.installationId, saved.keyVerifier)
        verifyPublicationIdentity(publication, saved)

        return { saved, migrations: migrations.slice(0, applied) }
      },
    }
  } finally {
    if (!opened) {
      await close()
    }
  }
}

async function fileMaterial(dataDir: string) {
  const keyPath = join(dataDir, 'installation.key')
  const markerPath = join(dataDir, publicationName)
  if (
    existsSync(join(dataDir, 'patchbay.sqlite')) ||
    !existsSync(keyPath) ||
    !existsSync(markerPath)
  ) {
    throw incompleteState()
  }
  const keyInfo = await stat(keyPath)
  const markerInfo = await stat(markerPath)
  if (keyInfo.size !== 32 || markerInfo.size > 4096) {
    throw incompleteState()
  }

  const retainedKey = await readFile(keyPath)
  const publication = await readPublication(dataDir, retainedKey)
  if (publication?.phase !== 'published' || publication.storage !== 'postgresql') {
    throw incompleteState()
  }
  const marker = await readFile(markerPath)
  return { publication, retainedKey, marker }
}

export function incompatiblePostgresDestination() {
  return new OperationError(
    'RESTORE_DATABASE_NOT_EMPTY',
    'Select a new dedicated empty PostgreSQL database with PATCHBAY_DATABASE_URL and an absent private --data-dir. The selected database was preserved.',
  )
}
