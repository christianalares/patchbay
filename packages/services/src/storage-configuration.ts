import { OperationError } from '@patchbay/utils'

export type StorageConfiguration =
  | { kind: 'sqlite' }
  | { kind: 'postgresql'; connectionString: string }

export function readStorageConfiguration(env: NodeJS.ProcessEnv): StorageConfiguration {
  const value = env.PATCHBAY_DATABASE_URL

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
      'Set PATCHBAY_DATABASE_URL to a PostgreSQL URL with an explicit host, database, and user.',
    )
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
