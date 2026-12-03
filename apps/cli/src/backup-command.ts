import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { link, lstat, open, realpath, unlink } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import {
  backupSecretBytes,
  exportStoppedInstallation,
  exportStoppedPostgres,
  maxBackupBytes,
  readSlackClientId,
  readStorageConfiguration,
  restoreInstallation,
  reviewStoppedPostgresWorkspace,
  reviewStoppedWorkspace,
} from '@patchbay/services'
import { OperationError, tryCatch } from '@patchbay/utils'
import { managementClient } from './management-client.js'
import { prompt, readJsonInput } from './terminal-input.js'

async function privateParent(path: string, failure: OperationError) {
  const parentPath = dirname(resolve(path))
  const parent = await lstat(parentPath)
  const canonical = await realpath(parentPath)

  if (
    !parent.isDirectory() ||
    parent.isSymbolicLink() ||
    parent.uid !== process.getuid?.() ||
    (parent.mode & 0o077) !== 0 ||
    canonical !== parentPath
  ) {
    throw failure
  }

  return { parentPath, parent }
}

async function privateSecret(path: string) {
  const [error, value] = await tryCatch(async () => {
    await privateParent(
      path,
      new OperationError(
        'INPUT_UNSAFE',
        'Secret input must be an owned regular single-link mode0600 file in private storage, without symlinks.',
      ),
    )
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
    try {
      const info = await file.stat()

      if (
        !info.isFile() ||
        info.nlink !== 1 ||
        info.uid !== process.getuid?.() ||
        (info.mode & 0o777) !== 0o600 ||
        info.size > 4096
      ) {
        throw new OperationError(
          'INPUT_UNSAFE',
          'Secret input must be an owned regular single-link mode0600 file in private storage, without symlinks.',
        )
      }

      const bytes = await file.readFile()
      try {
        return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
          .decode(bytes)
          .replace(/\r?\n$/, '')
      } finally {
        bytes.fill(0)
      }
    } finally {
      await file.close()
    }
  })

  if (error) {
    throw error instanceof OperationError
      ? error
      : new OperationError(
          'INPUT_UNSAFE',
          'Read secret input from an owned regular single-link mode0600 UTF-8 file in private storage without symlinks.',
        )
  }

  return value
}
async function stdinSecret() {
  const chunks: Buffer[] = []
  let count = 0
  for await (const chunk of process.stdin) {
    const bytes = Buffer.from(chunk)
    count += bytes.length

    if (count > 1026) {
      throw new OperationError(
        'INPUT_INVALID',
        'Backup secret input exceeds 1024 UTF-8 bytes plus one terminal newline.',
      )
    }

    chunks.push(bytes)
  }
  const bytes = Buffer.concat(chunks)
  try {
    const [error, value] = await tryCatch(() => {
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
    })

    if (error) {
      throw new OperationError(
        'INPUT_INVALID',
        'Supply valid UTF-8 secret input without NUL or embedded line breaks.',
      )
    }

    return value.replace(/\r?\n$/, '')
  } finally {
    bytes.fill(0)
    for (const chunk of chunks) {
      chunk.fill(0)
    }
  }
}

async function checkOutput(output: string) {
  const path = resolve(output)
  const { parentPath, parent } = await privateParent(
    path,
    new OperationError(
      'BACKUP_OUTPUT_UNSAFE',
      'Choose a new output file in an owned private directory without symlinked ancestors.',
    ),
  )
  const [existingError] = await tryCatch(() => lstat(path))

  if (!existingError || !('code' in existingError && existingError.code === 'ENOENT')) {
    throw new OperationError(
      'BACKUP_OUTPUT_EXISTS',
      'The output path exists or is unavailable. Preserve it and select a new filename; backups are never overwritten.',
    )
  }

  return { path, parentPath, parent }
}

function unconfirmedPublication() {
  return new OperationError(
    'BACKUP_PUBLICATION_UNCONFIRMED',
    'The backup may already be published. Inspect the private output before retrying with a new filename; never overwrite it.',
  )
}

async function receive(
  output: string,
  bytes: AsyncIterable<Uint8Array>,
  signal: AbortSignal,
  formatVersion = 1,
) {
  const { path, parentPath, parent } = await checkOutput(output)
  signal.throwIfAborted()
  const temporary = join(parentPath, `.patchbay-backup-${randomUUID()}`)
  const file = await open(temporary, 'wx', 0o600)
  let published = false
  let total = 0
  let header = Buffer.alloc(0)
  try {
    for await (const chunk of bytes) {
      signal.throwIfAborted()
      total += chunk.byteLength

      if (total > maxBackupBytes) {
        throw new OperationError(
          'BACKUP_INVALID',
          'The encrypted response exceeds the backup size limit.',
        )
      }

      if (header.length < 48) {
        header = Buffer.concat([header, Buffer.from(chunk).subarray(0, 48 - header.length)])
      }
      await file.writeFile(chunk)
    }

    if (
      header.length !== 48 ||
      !header.subarray(0, 8).equals(Buffer.from('PBYBKUP\0')) ||
      header.readUInt16BE(8) !== formatVersion ||
      header.readUInt16BE(10) !== 1 ||
      header.readBigUInt64BE(40) + 64n !== BigInt(total)
    ) {
      throw new OperationError(
        'BACKUP_INVALID',
        'The encrypted response is incomplete or unsupported. No backup was published.',
      )
    }

    signal.throwIfAborted()
    await file.sync()
    await file.close()
    const currentParent = await lstat(parentPath)

    if (parent.ino !== currentParent.ino || parent.dev !== currentParent.dev) {
      throw new Error('Output parent changed')
    }

    signal.throwIfAborted()
    await link(temporary, path)
    published = true
    signal.throwIfAborted()
    await unlink(temporary)
    const directory = await open(parentPath, 'r')
    try {
      await directory.sync()
    } finally {
      await directory.close()
    }
    const final = await lstat(path)

    if (!final.isFile() || final.nlink !== 1 || (final.mode & 0o777) !== 0o600) {
      throw new Error('Output identity changed')
    }

    signal.throwIfAborted()

    return total
  } catch (error) {
    if (published) {
      throw unconfirmedPublication()
    }

    if (error instanceof OperationError) {
      throw error
    }

    throw new OperationError(
      'BACKUP_OUTPUT_FAILED',
      'Could not publish a complete backup. Check private storage and select a new output filename.',
    )
  } finally {
    await file.close()
    await unlink(temporary).catch((error: unknown) => {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
        throw new OperationError(
          published ? 'BACKUP_PUBLICATION_UNCONFIRMED' : 'BACKUP_CLEANUP_REQUIRED',
          'Private temporary output may remain, and an encrypted final file may already be published. Inspect the output directory; never overwrite an existing backup.',
        )
      }
    })
  }
}

export async function backupCommand(args: string[]) {
  const [operation, ...flags] = args
  const { values } = parseArgs({
    args: flags,
    options: {
      'data-dir': { type: 'string' },
      workspace: { type: 'string' },
      acknowledge: { type: 'string' },
      output: { type: 'string' },
      input: { type: 'string' },
      'from-sqlite': { type: 'boolean' },
      yes: { type: 'boolean' },
      'input-stdin': { type: 'boolean' },
      origin: { type: 'string' },
      url: { type: 'string' },
      profile: { type: 'string' },
      'cli-dir': { type: 'string' },
      'allow-insecure-http': { type: 'boolean' },
      'backup-secret-stdin': { type: 'boolean' },
      'backup-secret-file': { type: 'string' },
      'password-stdin': { type: 'boolean' },
      'password-file': { type: 'string' },
      json: { type: 'boolean' },
    },
  })

  const directorySelected = values['data-dir'] !== undefined
  const mayUseLocalStorage =
    directorySelected ||
    ((operation === 'export' || operation === 'review-workspace') && !values.url && !values.profile)
  const storage = mayUseLocalStorage ? readStorageConfiguration(process.env) : null
  const environmentKey = storage?.kind === 'postgresql' ? storage.key : undefined
  const postgres = storage?.kind === 'postgresql' ? storage.connectionString : undefined
  const localTarget = directorySelected || environmentKey !== undefined

  if (
    values['from-sqlite'] &&
    (operation !== 'restore' || !postgres || values['password-stdin'] || values['password-file'])
  ) {
    throw new OperationError(
      'INPUT_INVALID',
      'Use --from-sqlite only with backup restore and a PostgreSQL database URL for a dedicated empty PostgreSQL destination. The collaborative source uses fresh Operator setup.',
    )
  }

  if (operation === 'review-workspace') {
    const { 'data-dir': dataDir, workspace, acknowledge, json, ...other } = values

    if (
      (!dataDir && !environmentKey) ||
      Object.values(other).some((value) => value !== undefined)
    ) {
      throw new OperationError(
        'INPUT_INVALID',
        'Stop Patchbay and use backup review-workspace --data-dir PATH --workspace ID [--acknowledge DIGEST]. Inspect the archived policy before acknowledging its digest.',
      )
    }

    const input = { workspaceId: workspace, acknowledgment: acknowledge }
    const receipt = postgres
      ? await reviewStoppedPostgresWorkspace(dataDir ?? '', postgres, input, environmentKey)
      : await reviewStoppedWorkspace(dataDir ?? '', input)
    process.stdout.write(`${JSON.stringify(receipt, null, json ? undefined : 2)}\n`)

    return
  }

  if (values.workspace !== undefined || values.acknowledge !== undefined) {
    throw new OperationError(
      'INPUT_INVALID',
      'Workspace policy options apply only to stopped backup review-workspace.',
    )
  }

  if (
    ['repairs', 'review-group', 'review-connection', 'review-catalog'].includes(operation ?? '')
  ) {
    if (
      values['data-dir'] ||
      values.input ||
      values.output ||
      values.origin ||
      values.yes ||
      values['backup-secret-stdin'] ||
      values['backup-secret-file'] ||
      values['password-stdin'] ||
      values['password-file'] ||
      (operation === 'repairs' && values['input-stdin']) ||
      (operation !== 'repairs' && !values['input-stdin'])
    ) {
      throw new OperationError(
        'INPUT_INVALID',
        'Start the restored installation and enroll a fresh Management Credential. Use backup repairs or backup review-group/review-connection/review-catalog --input-stdin with the exact password-checked recovery input.',
      )
    }

    const client = await managementClient(values)
    const input = operation === 'repairs' ? undefined : await readJsonInput()
    const report =
      operation === 'repairs'
        ? await client.request('restore')
        : await client.request(`restore/${operation?.slice(7)}`, 'POST', input)
    process.stdout.write(`${JSON.stringify(report, null, values.json ? undefined : 2)}\n`)

    return
  }

  if (operation === 'restore') {
    const { input, 'data-dir': dataDir, origin } = values

    if (
      !input ||
      !dataDir ||
      !origin ||
      values.output ||
      values['input-stdin'] ||
      values.url ||
      values.profile ||
      values['cli-dir'] ||
      values['allow-insecure-http'] ||
      (values['backup-secret-stdin'] && values['backup-secret-file']) ||
      (values['password-stdin'] && values['password-file']) ||
      (values['backup-secret-stdin'] && values['password-stdin'])
    ) {
      throw new OperationError(
        'INPUT_INVALID',
        'Use backup restore --input FILE --data-dir NEW_ABSOLUTE_PATH --origin URL with a private backup secret. Owner archives also require a separate new password.',
      )
    }

    if (!values.yes) {
      const acknowledgment = await prompt(
        'Restore resets all local authority and requires access policy, provider and client repairs. Stop the original before using the recovered copy. Type restore to continue: ',
      )

      if (acknowledgment !== 'restore') {
        throw new OperationError(
          'INPUT_INVALID',
          'Noninteractive restore requires --yes acknowledging the fresh-authority reset and repair requirements.',
        )
      }
    }
    const value = values['backup-secret-stdin']
      ? await stdinSecret()
      : values['backup-secret-file']
        ? await privateSecret(values['backup-secret-file'])
        : await prompt('Backup secret (hidden): ', true)
    const password = values['password-stdin']
      ? await stdinSecret()
      : values['password-file']
        ? await privateSecret(values['password-file'])
        : undefined
    const slackClientId = postgres && readSlackClientId(process.env)
    const secret = backupSecretBytes(value)
    const controller = new AbortController()
    const abort = () => controller.abort()
    process.once('SIGINT', abort)
    process.once('SIGTERM', abort)
    const timer = setTimeout(abort, 180_000)
    try {
      const restore = (password?: string) => {
        return restoreInstallation({
          input,
          dataDir,
          origin,
          ...(password === undefined ? {} : { password }),
          ...(postgres === undefined ? {} : { postgres }),
          ...(environmentKey && { environmentKey }),
          ...(slackClientId && { slackClientId }),
          ...(values['from-sqlite'] ? { fromSqlite: true } : {}),
          secret,
          signal: controller.signal,
        })
      }
      const [error, first] = await tryCatch(() => restore(password))
      let report = first
      if (error) {
        if (
          !(error instanceof OperationError) ||
          error.code !== 'RESTORE_PASSWORD_REQUIRED' ||
          password !== undefined ||
          !process.stdin.isTTY ||
          controller.signal.aborted
        ) {
          throw error
        }

        const replacement = await prompt(
          'New Owner password (hidden; must differ from archive): ',
          true,
        )
        const confirmation = await prompt('Confirm new Owner password (hidden): ', true)

        if (replacement !== confirmation) {
          throw new OperationError('INPUT_INVALID', 'New Owner passwords do not match.')
        }

        report = await restore(replacement)
      }
      process.stdout.write(`${JSON.stringify(report, null, values.json ? undefined : 2)}\n`)
    } finally {
      clearTimeout(timer)
      secret.fill(0)
      process.off('SIGINT', abort)
      process.off('SIGTERM', abort)
    }

    return
  }

  if (
    operation !== 'export' ||
    values.input ||
    values.yes ||
    values['input-stdin'] ||
    !values.output ||
    (localTarget &&
      (values.url ||
        values.profile ||
        values['cli-dir'] ||
        values['password-file'] ||
        values['password-stdin'] ||
        values['allow-insecure-http'])) ||
    (!localTarget && values.origin) ||
    (!localTarget && !values.url && !values.profile)
  ) {
    throw new OperationError(
      'INPUT_INVALID',
      'Use backup export with --data-dir PATH or --url URL/--profile NAME, and --output NEW_FILE. Online and stopped options cannot be combined.',
    )
  }

  if (
    (values['backup-secret-stdin'] && values['backup-secret-file']) ||
    (values['password-stdin'] && values['password-file']) ||
    (values['password-stdin'] && values['backup-secret-stdin'])
  ) {
    throw new OperationError(
      'INPUT_INVALID',
      'Choose one backup secret input and a separate Owner password input; two secrets cannot consume the same stdin.',
    )
  }

  await checkOutput(values.output)
  const value = values['backup-secret-stdin']
    ? await stdinSecret()
    : values['backup-secret-file']
      ? await privateSecret(values['backup-secret-file'])
      : await prompt('Backup secret (hidden; keep separately): ', true)

  if (
    !values['backup-secret-stdin'] &&
    !values['backup-secret-file'] &&
    value !== (await prompt('Confirm backup secret (hidden): ', true))
  ) {
    throw new OperationError('INPUT_INVALID', 'Backup secrets did not match.')
  }

  const secret = backupSecretBytes(value)
  const controller = new AbortController()
  const abort = () => controller.abort()
  process.once('SIGINT', abort)
  process.once('SIGTERM', abort)
  const timer = setTimeout(abort, 180_000)
  try {
    if (localTarget) {
      const dataDir = values['data-dir'] ?? ''
      const artifact = postgres
        ? await exportStoppedPostgres(
            dataDir,
            postgres,
            secret,
            controller.signal,
            values.origin,
            environmentKey,
          )
        : await exportStoppedInstallation(dataDir, secret, controller.signal, values.origin)
      try {
        await receive(
          values.output,
          artifact.bytes(),
          artifact.signal,
          artifact.receipt.formatVersion,
        )
        await artifact.dispose()

        if (artifact.signal.aborted) {
          throw unconfirmedPublication()
        }

        process.stdout.write(`${JSON.stringify(artifact.receipt)}\n`)
      } finally {
        await artifact.dispose()
      }
    } else {
      const password = values['password-stdin']
        ? await stdinSecret()
        : values['password-file']
          ? await privateSecret(values['password-file'])
          : await prompt('Current Owner password (hidden): ', true)
      const client = await managementClient(values)
      const artifact = await client.backup({ backupSecret: value, password }, controller.signal)
      const reader = artifact.body.getReader()
      async function* bytes() {
        try {
          while (true) {
            const next = await reader.read()

            if (next.done) {
              return
            }

            yield next.value
          }
        } finally {
          await reader.cancel()
          reader.releaseLock()
        }
      }
      await receive(values.output, bytes(), controller.signal)
      process.stdout.write(`${JSON.stringify(artifact.receipt)}\n`)
    }
  } finally {
    clearTimeout(timer)
    secret.fill(0)
    process.off('SIGINT', abort)
    process.off('SIGTERM', abort)
  }
}
