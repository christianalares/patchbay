import { createHash } from 'node:crypto'
import { OperationError } from '@patchbay/utils'

export type StorageConfiguration =
  | { kind: 'sqlite' }
  | { kind: 'postgresql'; connectionString: string; key?: Buffer }

export function readStorageConfiguration(env: NodeJS.ProcessEnv): StorageConfiguration {
  const value = env.DATABASE_URL ?? env.PATCHBAY_DATABASE_URL

  if (value === undefined) {
    return { kind: 'sqlite' }
  }

  const url = URL.parse(value)
  if (
    !url ||
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !url.hostname ||
    !url.username ||
    url.pathname.length < 2 ||
    url.hash ||
    value.trim() !== value ||
    /[\r\n\0]/.test(value)
  ) {
    throw new OperationError(
      'CONFIG_INVALID',
      'Set DATABASE_URL (formerly PATCHBAY_DATABASE_URL) to a PostgreSQL URL with an explicit host, database, and user.',
    )
  }

  if (env.DATABASE_URL !== undefined || env.AUTH_SECRET !== undefined) {
    const secret = env.AUTH_SECRET
    if (!secret || secret.trim() !== secret || Buffer.byteLength(secret) < 32) {
      throw new OperationError(
        'CONFIG_INVALID',
        'Set AUTH_SECRET to a stable, randomly generated secret of at least 32 bytes.',
      )
    }
    // A hex-encoded legacy key preserves previously encrypted credentials and sessions.
    const key = /^[0-9a-f]{64}$/i.test(secret)
      ? Buffer.from(secret, 'hex')
      : createHash('sha256').update(secret).digest()
    return { kind: 'postgresql', connectionString: value, key }
  }
  return { kind: 'postgresql', connectionString: value }
}

export function storageCapabilityUnavailable() {
  return new OperationError(
    'STORAGE_CAPABILITY_UNAVAILABLE',
    'This operation is unavailable for PostgreSQL installations in this release.',
  )
}

export function requireSqliteStorage(storage: StorageConfiguration) {
  if (storage.kind !== 'sqlite') {
    throw storageCapabilityUnavailable()
  }
}
