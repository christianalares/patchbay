import { createDecipheriv, createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdtemp, open, realpath, rename, rm, statfs } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import type { restoreReportSchema } from '@patchbay/contracts'
import { OperationError, tryCatch } from '@patchbay/utils'
import { backupOrigin, deriveKey, maxBackupBytes } from './backup.js'
import type { PostgresDatabase } from './postgres-database.js'
import { commitPostgresRestore } from './postgres-restore.js'
import { postgresSnapshotName } from './postgres-snapshot.js'
import { postgresRestoreManifestSchema, restoreFailure, restoreJson } from './restore-format.js'

function destinationExists() {
  return new OperationError(
    'RESTORE_DESTINATION_EXISTS',
    'The restore destination exists or is unavailable. Restore beside the original into a new absent directory. After validation, stop the original and explicitly repoint its supervisor; never run both copies.',
  )
}
async function absent(path: string) {
  const [error] = await tryCatch(() => lstat(path))

  if (!error || !('code' in error && error.code === 'ENOENT')) {
    throw destinationExists()
  }
}
async function trustedDestination(input: string) {
  if (!isAbsolute(input)) {
    throw new OperationError(
      'INPUT_INVALID',
      'Restore requires an absolute new --data-dir beneath an owned private parent.',
    )
  }

  const selected = resolve(input)
  const parentPath = dirname(selected)
  const canonical = await realpath(parentPath)
  // macOS's system-owned /tmp and /var aliases are canonicalized once. No
  // user-selected symlink below those aliases is accepted.
  const alias = parentPath.replace(/^\/(tmp|var)(?=\/|$)/, '/private/$1')
  const parent = await lstat(parentPath)

  if (
    !parent.isDirectory() ||
    parent.isSymbolicLink() ||
    parent.uid !== process.getuid?.() ||
    (parent.mode & 0o077) !== 0 ||
    (canonical !== parentPath && canonical !== alias)
  ) {
    throw new OperationError(
      'RESTORE_STORAGE_UNSAFE',
      'Choose an owned mode0700 parent without symlinked ancestors. Existing installations are never replaced.',
    )
  }

  const path = join(canonical, basename(selected))
  await absent(path)

  return { path, parentPath: canonical, parent }
}
async function sync(path: string) {
  const handle = await open(path, 'r')
  try {
    await handle.sync()
  } finally {
    await handle.close()
  }
}
export async function restoreInstallation(options: {
  input: string
  dataDir: string
  origin: string
  secret: Buffer
  signal: AbortSignal
  environmentKey: Buffer
  slackClientId?: string
  connectionString: string
}) {
  const { secret } = options
  const signal = AbortSignal.any([options.signal, AbortSignal.timeout(180_000)])
  const destination = await trustedDestination(options.dataDir)
  const origin = backupOrigin(options.origin)
  const input = await open(resolve(options.input), constants.O_RDONLY | constants.O_NOFOLLOW)
  let stage: string | undefined
  let published = false
  let postgresCommitAttempted = false
  let postgres: PostgresDatabase | undefined
  let derived: Buffer | undefined
  let result: typeof restoreReportSchema._output | undefined
  let failure: OperationError | undefined
  try {
    const info = await input.stat()
    const inputParent = await lstat(dirname(resolve(options.input)))
    const inputParentPath = dirname(resolve(options.input))
    const canonicalInputParent = await realpath(inputParentPath)

    if (
      !info.isFile() ||
      info.nlink !== 1 ||
      info.uid !== process.getuid?.() ||
      (info.mode & 0o777) !== 0o600 ||
      !inputParent.isDirectory() ||
      inputParent.uid !== process.getuid?.() ||
      (inputParent.mode & 0o077) !== 0 ||
      (canonicalInputParent !== inputParentPath &&
        canonicalInputParent !== inputParentPath.replace(/^\/(tmp|var)(?=\/|$)/, '/private/$1'))
    ) {
      throw new OperationError(
        'INPUT_UNSAFE',
        'Use an owned regular single-link mode0600 backup file in private storage, without symlinks.',
      )
    }

    if (info.size < 68 || info.size > maxBackupBytes) {
      throw restoreFailure()
    }

    const header = Buffer.alloc(48)
    await input.read(header, 0, 48, 0)

    if (!header.subarray(0, 8).equals(Buffer.from('PBYBKUP\0'))) {
      throw restoreFailure()
    }

    if (header.readUInt16BE(8) !== 2 || header.readUInt16BE(10) !== 1) {
      throw new OperationError('BACKUP_UNSUPPORTED', 'Use a PostgreSQL version 2 Patchbay backup.')
    }

    const length = header.readBigUInt64BE(40)
    if (length + 64n !== BigInt(info.size) || length > BigInt(maxBackupBytes - 64) || length < 4n) {
      throw restoreFailure()
    }

    const space = await statfs(destination.parentPath, { bigint: true })

    if (space.bavail * space.bsize < length * 4n + 16n * 1024n * 1024n) {
      throw new OperationError(
        'RESTORE_STORAGE_FULL',
        'Restore needs private free space for four times the payload plus validation work. Free space and retry into a new absent directory.',
      )
    }

    signal.throwIfAborted()
    stage = await mkdtemp(join(destination.parentPath, '.patchbay-restore-'))
    const stagedIdentity = await lstat(stage)
    derived = await deriveKey(secret, header.subarray(12, 28), signal)
    const tag = Buffer.alloc(16)
    await input.read(tag, 0, 16, info.size - 16)
    const decipher = createDecipheriv('aes-256-gcm', derived, header.subarray(28, 40), {
      authTagLength: 16,
    })
    decipher.setAAD(header)
    decipher.setAuthTag(tag)
    const plaintext = join(stage, 'authenticated-payload')
    const output = await open(plaintext, 'wx', 0o600)
    try {
      for await (const chunk of input.createReadStream({
        start: 48,
        end: info.size - 17,
        autoClose: false,
        highWaterMark: 64 * 1024,
        signal,
      })) {
        await output.writeFile(decipher.update(chunk))
      }
      await output.writeFile(decipher.final())
      await output.close()
    } finally {
      await output.close()
    }
    derived.fill(0)
    derived = undefined
    signal.throwIfAborted()
    const payload = await open(plaintext, 'r')
    let manifest: ReturnType<typeof postgresRestoreManifestSchema.parse>
    try {
      const prefix = Buffer.alloc(4)
      await payload.read(prefix, 0, 4, 0)
      const manifestLength = prefix.readUInt32BE(0)

      if (manifestLength < 2 || manifestLength > 65536 || manifestLength + 4 > Number(length)) {
        throw restoreFailure()
      }

      const json = Buffer.alloc(manifestLength)
      await payload.read(json, 0, manifestLength, 4)
      const manifestValue = restoreJson(json, 16)
      manifest = postgresRestoreManifestSchema.parse(manifestValue)

      if (
        backupOrigin(manifest.canonicalOrigin) !== manifest.canonicalOrigin ||
        manifest.components.key.length !== 32 ||
        manifest.components.publication.length < 1 ||
        manifest.components.publication.length > 4096
      ) {
        throw restoreFailure()
      }

      let offset = 4 + manifestLength
      for (const [component, name] of [
        ['key', 'installation.key'],
        ['publication', 'installation-state.json'],
        ['database', postgresSnapshotName],
      ] as const) {
        const declaration = manifest.components[component]

        if (offset + declaration.length > Number(length)) {
          throw restoreFailure()
        }

        const file = await open(join(stage, name), 'wx', 0o600)
        const hash = createHash('sha256')
        try {
          for await (const chunk of payload.createReadStream({
            start: offset,
            end: offset + declaration.length - 1,
            autoClose: false,
            highWaterMark: 64 * 1024,
            signal,
          })) {
            hash.update(chunk)
            await file.writeFile(chunk)
          }
        } finally {
          await file.close()
        }

        if (hash.digest('hex') !== declaration.sha256) {
          throw restoreFailure()
        }

        offset += declaration.length
      }

      if (offset !== Number(length)) {
        throw restoreFailure()
      }
    } finally {
      await payload.close()
    }
    const staging = stage
    const { database, report } = await commitPostgresRestore({
      stage,
      plaintext,
      manifest,
      connectionString: options.connectionString,
      environmentKey: options.environmentKey,
      ...(options.slackClientId && { slackClientId: options.slackClientId }),
      origin,
      signal,
      async beforeCommit() {
        await sync(staging)
        // Persist the recovery-stage name before the remote COMMIT can execute.
        await sync(destination.parentPath)
        await absent(destination.path)
        signal.throwIfAborted()
        postgresCommitAttempted = true
      },
    })
    postgres = database
    const parent = await lstat(destination.parentPath)

    if (
      parent.dev !== destination.parent.dev ||
      parent.ino !== destination.parent.ino ||
      (parent.mode & 0o077) !== 0 ||
      parent.uid !== process.getuid?.()
    ) {
      throw restoreFailure()
    }

    await absent(destination.path)
    postgres?.ownershipLost.throwIfAborted()
    signal.throwIfAborted()
    await rename(stage, destination.path)
    published = true
    signal.throwIfAborted()
    await sync(destination.parentPath)
    const final = await lstat(destination.path)

    if (
      !final.isDirectory() ||
      final.ino !== stagedIdentity.ino ||
      final.dev !== stagedIdentity.dev ||
      final.uid !== process.getuid?.() ||
      (final.mode & 0o077) !== 0
    ) {
      throw restoreFailure()
    }

    postgres?.ownershipLost.throwIfAborted()
    signal.throwIfAborted()
    result = report
  } catch (error) {
    if (postgresCommitAttempted && stage) {
      failure = unconfirmedPostgresRestore(stage, destination.path)
    } else if (
      error instanceof Error &&
      'code' in error &&
      ['EEXIST', 'ENOTEMPTY'].includes(String(error.code))
    ) {
      failure = destinationExists()
    } else {
      failure = error instanceof OperationError ? error : restoreFailure()
    }
  } finally {
    derived?.fill(0)
    const [inputError] = await tryCatch(() => input.close())
    const [databaseError] = await tryCatch(() => postgres?.close())
    if (inputError || databaseError) {
      failure =
        postgresCommitAttempted && stage
          ? unconfirmedPostgresRestore(stage, destination.path)
          : (failure ?? restoreFailure())
    }
    if (stage && !published && !postgresCommitAttempted) {
      const cleanupPath = stage
      const [cleanupError] = await tryCatch(() => {
        return rm(cleanupPath, { recursive: true, force: true })
      })
      if (cleanupError) {
        failure = new OperationError(
          'RESTORE_CLEANUP_REQUIRED',
          'A private unadopted restore staging directory may contain plaintext. Inspect and remove it as the owning account; no destination success is confirmed.',
        )
      }
    }
  }

  if (failure) {
    throw failure
  }

  if (!result) {
    throw restoreFailure()
  }

  return result
}

function unconfirmedPostgresRestore(stage: string, destination: string) {
  return new OperationError(
    'RESTORE_PUBLICATION_UNCONFIRMED',
    `The PostgreSQL restore may have committed. Preserve the selected database and both paths: ${JSON.stringify(destination)} and ${JSON.stringify(stage)}. Keep both copies stopped. Inspect the final directory and matching database under ordinary installation ownership, or follow the documented staged recovery procedure. Any fresh retry needs another empty database and absent directory.`,
  )
}
