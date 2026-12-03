import { fork } from 'node:child_process'
import { createDecipheriv, createHash } from 'node:crypto'
import { once } from 'node:events'
import { constants } from 'node:fs'
import { lstat, mkdtemp, open, realpath, rename, rm, statfs } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { restoreReportSchema } from '@patchbay/contracts'
import { OperationError, tryCatch } from '@patchbay/utils'
import { backupOrigin, deriveKey, maxBackupBytes } from './backup.js'
import {
  connectionShortcutNameConflictCode,
  retainedConnectionShortcutNameConflict,
} from './connection-shortcut-name.js'
import { acquireInstallationLock } from './installation-lock.js'
import type { PostgresDatabase } from './postgres-database.js'
import { commitPostgresRestore } from './postgres-restore.js'
import { postgresSnapshotName } from './postgres-snapshot.js'
import {
  assertRestoreVersion,
  type BackupManifest,
  maxPostgresSnapshotBytes,
  maxRestoreReportBytes,
  postgresRestoreManifestSchema,
  restoreFailure,
  restoreJson,
  restoreManifestSchema,
  unsupportedSqliteCutover,
} from './restore-format.js'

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
async function validateChild(
  input: {
    stage: string
    manifest: BackupManifest
    origin: string
    password?: string
    fromSqlite?: boolean
  },
  signal: AbortSignal,
) {
  const { stage, fromSqlite = false } = input
  const env: NodeJS.ProcessEnv = { ...process.env, TMPDIR: stage, SQLITE_TMPDIR: stage }
  delete env.DATABASE_URL
  delete env.AUTH_SECRET
  delete env.PATCHBAY_DATABASE_URL
  const child = fork(fileURLToPath(new URL('./restore-validation.js', import.meta.url)), [], {
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    serialization: 'advanced',
    execArgv: [
      ...process.execArgv.filter((value) => !value.startsWith('--max-old-space-size')),
      '--max-old-space-size=256',
    ],
    env,
  })
  const closed = once(child, 'close')
  const abort = () => child.kill('SIGKILL')
  signal.addEventListener('abort', abort, { once: true })
  let result: unknown
  child.on('message', (value: unknown) => {
    result = value
  })
  try {
    signal.throwIfAborted()
    child.send({ ...input, fromSqlite })
    await closed
    signal.throwIfAborted()

    if (!result || typeof result !== 'object' || !('ok' in result) || result.ok !== true) {
      const code =
        result && typeof result === 'object' && 'code' in result ? result.code : undefined

      if (code === 'RESTORE_PASSWORD_REQUIRED' || code === 'RESTORE_PASSWORD_REUSED') {
        throw new OperationError(
          code,
          'Supply a valid new Owner password that differs from the archived password. The original installation is unchanged.',
        )
      }

      if (code === 'RESTORE_ORIGIN_INVALID') {
        throw new OperationError(
          code,
          'Choose an HTTPS origin or a loopback HTTP development origin for the restored collaborative installation.',
        )
      }

      if (code === connectionShortcutNameConflictCode) {
        throw retainedConnectionShortcutNameConflict()
      }

      if (code === 'SQLITE_SOURCE_UNSUPPORTED') {
        throw unsupportedSqliteCutover()
      }

      throw restoreFailure(code === 'BACKUP_INCOMPATIBLE' ? code : undefined)
    }

    return result
  } finally {
    child.kill('SIGKILL')
    await closed.catch(() => {})
    signal.removeEventListener('abort', abort)
  }
}

export async function restoreInstallation(options: {
  input: string
  dataDir: string
  origin: string
  password?: string
  secret: Buffer
  signal: AbortSignal
  environmentKey?: Buffer
  slackClientId?: string
  postgres?: string
  fromSqlite?: boolean
}) {
  const { secret } = options
  const signal = AbortSignal.any([options.signal, AbortSignal.timeout(180_000)])
  const destination = await trustedDestination(options.dataDir)
  const origin = backupOrigin(options.origin)
  const input = await open(resolve(options.input), constants.O_RDONLY | constants.O_NOFOLLOW)
  let stage: string | undefined
  let release: (() => void) | undefined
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

    const version = header.readUInt16BE(8)
    const sqliteArchive = version === 1 && Boolean(options.postgres) === Boolean(options.fromSqlite)
    const postgresArchive = version === 2 && options.postgres && !options.fromSqlite

    if (header.readUInt16BE(10) !== 1 || !(sqliteArchive || postgresArchive)) {
      throw new OperationError(
        'BACKUP_UNSUPPORTED',
        'Version 1 restores to SQLite without PATCHBAY_DATABASE_URL. To migrate a supported SQLite backup, set PATCHBAY_DATABASE_URL and use --from-sqlite. PostgreSQL version 2 requires PATCHBAY_DATABASE_URL without --from-sqlite.',
      )
    }

    const length = header.readBigUInt64BE(40)

    const maxPayload = version === 2 ? maxPostgresSnapshotBytes + 128 * 1024 : maxBackupBytes
    if (length + 64n !== BigInt(info.size) || length > BigInt(maxPayload - 64) || length < 4n) {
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
    release = await acquireInstallationLock(stage)
    const stagedIdentity = await lstat(stage)
    const stagedLock = await lstat(join(stage, 'installation-lock.sqlite'))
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
    let manifest: BackupManifest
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
      if (version === 1) {
        assertRestoreVersion(manifestValue)
        manifest = restoreManifestSchema.parse(manifestValue)
      } else {
        manifest = postgresRestoreManifestSchema.parse(manifestValue)
      }

      if (
        backupOrigin(manifest.canonicalOrigin) !== manifest.canonicalOrigin ||
        manifest.components.key.length !== 32 ||
        manifest.components.publication.length < 1 ||
        manifest.components.publication.length > 4096 ||
        (manifest.version === 1 && manifest.components.database.length < 512)
      ) {
        throw restoreFailure()
      }

      let offset = 4 + manifestLength
      for (const [component, name] of [
        ['key', 'installation.key'],
        ['publication', 'installation-state.json'],
        ['database', manifest.version === 1 ? 'patchbay.sqlite' : postgresSnapshotName],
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
    let report: typeof restoreReportSchema._output
    if (options.postgres) {
      if (options.password !== undefined) {
        throw new OperationError(
          'INPUT_INVALID',
          'PostgreSQL collaborative restore uses fresh local Operator setup. Omit Owner password input.',
        )
      }

      if (manifest.version === 1) {
        await validateChild({ stage, manifest, origin, fromSqlite: true }, signal)
        for (const suffix of ['', '-wal', '-shm', '-journal']) {
          await rm(join(stage, `patchbay.sqlite${suffix}`), { force: true })
        }
      }
      const staging = stage
      const restored = await commitPostgresRestore({
        stage,
        plaintext,
        manifest,
        connectionString: options.postgres,
        ...(options.environmentKey && { environmentKey: options.environmentKey }),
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
      postgres = restored.database
      report = restored.report
    } else {
      await validateChild(
        {
          stage,
          manifest,
          origin,
          ...(options.password === undefined ? {} : { password: options.password }),
        },
        signal,
      )
      const reportFile = await open(join(stage, 'restore-report.json'), 'r')
      try {
        const reportStat = await reportFile.stat()

        if (reportStat.size > maxRestoreReportBytes + 1) {
          throw restoreFailure()
        }

        const reportBytes = await reportFile.readFile()
        report = restoreReportSchema.parse(restoreJson(reportBytes))
      } finally {
        await reportFile.close()
      }
      await rm(plaintext)
      for (const suffix of ['-wal', '-shm', '-journal']) {
        await rm(join(stage, `patchbay.sqlite${suffix}`), { force: true })
      }
      for (const name of [
        'patchbay.sqlite',
        'installation.key',
        'installation-state.json',
        'restore-report.json',
      ]) {
        await sync(join(stage, name))
      }
      await sync(stage)
    }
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

    const finalLock = await lstat(join(destination.path, 'installation-lock.sqlite'))

    if (finalLock.ino !== stagedLock.ino || finalLock.dev !== stagedLock.dev) {
      throw restoreFailure()
    }

    postgres?.ownershipLost.throwIfAborted()
    signal.throwIfAborted()
    result = report
  } catch (error) {
    if (postgresCommitAttempted && stage) {
      failure = unconfirmedPostgresRestore(stage, destination.path)
    } else if (published) {
      failure = new OperationError(
        'RESTORE_PUBLICATION_UNCONFIRMED',
        'The complete restored directory may already be published. Preserve it and inspect with a normal locked start, status and new Owner login. Retry refuses existing destinations; do not overwrite or run both installations.',
      )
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
    const [lockError] = await tryCatch(() => release?.())
    if (inputError || lockError || databaseError) {
      failure =
        postgresCommitAttempted && stage
          ? unconfirmedPostgresRestore(stage, destination.path)
          : published
            ? new OperationError(
                'RESTORE_PUBLICATION_UNCONFIRMED',
                'A complete restored directory may already be published. Preserve it and inspect with a normal locked start and new Owner login before choosing another absent destination.',
              )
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
