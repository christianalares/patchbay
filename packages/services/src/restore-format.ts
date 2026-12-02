import type { RestoreReport } from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import { z } from 'zod'
import { parseStrictJson } from './strict-json.js'

// Policy evidence aggregates many bounded roster, grant and observation rows.
export const maxRestoreReportBytes = 16 * 1024 * 1024

export function serializeRestoreReport(report: RestoreReport) {
  const text = JSON.stringify(report)

  if (Buffer.byteLength(text) > maxRestoreReportBytes) {
    throw restoreFailure()
  }

  return text
}

export const restoreComponentSchema = z.strictObject({
  length: z
    .int()
    .nonnegative()
    .max(1024 ** 3),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
})
export const restoreManifestSchema = z.strictObject({
  version: z.literal(1),
  producerVersion: z.string().min(1).max(64),
  migrations: z
    .array(
      z.strictObject({
        id: z.int().positive(),
        checksum: z.string().regex(/^[a-f0-9]{64}$/),
      }),
    )
    .min(1)
    .max(100),
  installationId: z.uuid(),
  createdAt: z.iso.datetime(),
  exportTime: z.iso.datetime(),
  canonicalOrigin: z.string().max(2048),
  restorePolicy: z.literal('reauthorize-v1'),
  components: z.strictObject({
    key: restoreComponentSchema,
    publication: restoreComponentSchema,
    database: restoreComponentSchema,
  }),
})
export type RestoreManifest = z.infer<typeof restoreManifestSchema>

export const maxPostgresSnapshotBytes = 32 * 1024 * 1024
export const postgresRestoreManifestSchema = restoreManifestSchema.extend({
  version: z.literal(2),
  storage: z.literal('postgresql'),
  components: restoreManifestSchema.shape.components.extend({
    database: restoreComponentSchema.extend({
      length: z.int().positive().max(maxPostgresSnapshotBytes),
    }),
  }),
})
export type PostgresRestoreManifest = z.infer<typeof postgresRestoreManifestSchema>
export type BackupManifest = RestoreManifest | PostgresRestoreManifest

export function unsupportedSqliteCutover() {
  return new OperationError(
    'SQLITE_SOURCE_UNSUPPORTED',
    'SQLite cutover requires the supported collaborative release and data profile. Use the SQLite backup with a compatible SQLite release for other profiles.',
  )
}

export function restoreFailure(code = 'BACKUP_INVALID') {
  return new OperationError(
    code,
    code === 'BACKUP_INCOMPATIBLE' || code === 'BACKUP_UNSUPPORTED'
      ? 'This backup is unsupported or incompatible. Use a release supporting its exact format, schema and credential profiles; no downgrade or replacement was attempted.'
      : 'The backup could not be authenticated or validated. Check the backup secret and complete artifact; no destination was published.',
  )
}
export function restoreJson(bytes: Buffer, depth = 32, maxValues?: number): unknown {
  const text = new TextDecoder('utf-8', {
    fatal: true,
    ignoreBOM: true,
  }).decode(bytes)
  const parsed = parseStrictJson(text, depth, maxValues)
  function numbers(value: unknown) {
    if (
      typeof value === 'number' &&
      (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value)))
    ) {
      throw restoreFailure()
    }

    if (value && typeof value === 'object') {
      for (const item of Object.values(value)) {
        numbers(item)
      }
    }
  }
  numbers(parsed)

  return parsed
}

export function assertRestoreVersion(input: unknown, field = 'version') {
  const parsed = z.record(z.string(), z.unknown()).safeParse(input)

  if (parsed.success && typeof parsed.data[field] === 'number' && parsed.data[field] !== 1) {
    throw restoreFailure('BACKUP_INCOMPATIBLE')
  }
}
