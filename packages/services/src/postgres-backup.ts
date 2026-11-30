import { randomBytes } from 'node:crypto'
import { mkdtemp, open, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { OperationError } from '@patchbay/utils'
import { sql } from 'drizzle-orm'
import { backupComponent, backupFailure, backupOrigin, deriveKey, encryptBackup } from './backup.js'
import { postgresMigrationIdentity } from './postgres-migrations.js'
import {
  capturePostgresSnapshot,
  parsePostgresSnapshot,
  postgresSnapshotMigrationCount,
  validatePostgresSnapshot,
} from './postgres-snapshot.js'
import { postgresRestoreManifestSchema } from './restore-format.js'
import { openStoppedPostgres } from './stopped-postgres.js'

export async function exportStoppedPostgres(
  directory: string,
  connectionString: string,
  secret: Buffer,
  callerSignal: AbortSignal,
  origin?: string,
) {
  const deadline = AbortSignal.any([callerSignal, AbortSignal.timeout(180_000)])
  const source = await openStoppedPostgres(directory, connectionString, deadline)
  const signal = AbortSignal.any([deadline, source.database.ownershipLost])
  let stage: string | undefined
  let derived: Buffer | undefined
  let payload: Buffer | undefined
  let disposed = false

  async function dispose() {
    if (disposed) {
      return
    }
    disposed = true
    derived?.fill(0)
    payload?.fill(0)
    try {
      if (stage) {
        await rm(stage, { recursive: true, force: true })
      }
    } finally {
      await source.close()
    }
  }

  try {
    stage = await mkdtemp(join(source.dataDir, '.backup-'))
    const path = join(stage, 'postgres.json')
    const file = await open(path, 'wx', 0o600)
    const manifest = await source.database
      .transaction(async (db) => {
        await db.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY`)
        const { saved, migrations } = await source.verify(db)
        const history = migrations.map(postgresMigrationIdentity)
        const applied = postgresSnapshotMigrationCount(history)
        const exportTime = new Date().toISOString()
        try {
          await capturePostgresSnapshot(db, applied, file, signal)
        } finally {
          await file.close()
        }

        return {
          version: 2 as const,
          storage: 'postgresql' as const,
          producerVersion: '0.1.0',
          migrations: history,
          installationId: saved.installationId,
          createdAt: saved.createdAt,
          exportTime,
          canonicalOrigin: backupOrigin(origin ?? saved.recoveryOrigin),
          restorePolicy: 'reauthorize-v1' as const,
        }
      })
      .finally(() => file.close())
    const contents = await readFile(path, { signal })
    payload = contents
    await validatePostgresSnapshot(
      parsePostgresSnapshot(contents),
      source.key,
      manifest.installationId,
      manifest.migrations.length,
      signal,
    )
    const metadata = postgresRestoreManifestSchema.parse({
      ...manifest,
      components: {
        key: backupComponent(source.key),
        publication: backupComponent(source.marker),
        database: backupComponent(contents),
      },
    })
    const salt = randomBytes(16)
    const nonce = randomBytes(12)
    derived = await deriveKey(secret, salt, signal)
    secret.fill(0)

    return encryptBackup({
      key: derived,
      salt,
      nonce,
      version: 2,
      manifest: Buffer.from(JSON.stringify(metadata)),
      exportTime: metadata.exportTime,
      installationKey: source.key,
      publication: source.marker,
      payloadLength: contents.length,
      async *payload() {
        for (let offset = 0; offset < contents.length; offset += 64 * 1024) {
          yield contents.subarray(offset, offset + 64 * 1024)
        }
      },
      signal,
      dispose,
    })
  } catch (error) {
    await dispose()
    throw error instanceof OperationError ? error : backupFailure()
  } finally {
    secret.fill(0)
  }
}
