import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { installationStatusSchema } from '@patchbay/contracts'
import { defaultServerPort } from '@patchbay/services'
import { isOperationError, OperationError, tryCatch } from '@patchbay/utils'
import { backupCommand } from './backup-command.js'
import { operatorCommand } from './operator-command.js'
import { skillSyncCommand } from './skill-sync-command.js'

async function main() {
  const [command, ...args] = process.argv.slice(2)
  if (
    !command ||
    command === '--help' ||
    command === '-h' ||
    (command === 'serve' && args[0] === '--help')
  ) {
    process.stdout.write(`Patchbay

  patchbay serve [--host HOST] [--port PORT] [--origin URL] [--mcp-origin URL --mcp-port PORT]
  patchbay status [--url URL] [--json]
  patchbay skills sync --from FILE [--directory ABSOLUTE_DIRECTORY]
  patchbay operator setup [--output PRIVATE_FILE] [--json]
  patchbay operator signup --public-signup on|off [--json]
  patchbay backup export --output NEW_FILE [--origin URL] [--backup-secret-stdin|--backup-secret-file PATH]
  patchbay backup restore --input FILE --data-dir NEW_ABSOLUTE_PATH --origin URL [--backup-secret-stdin|--backup-secret-file PATH] [--yes]
  patchbay backup review-workspace --workspace ID [--acknowledge DIGEST] [--json]

Set DATABASE_URL and AUTH_SECRET for serving and stopped maintenance.
Use a dedicated empty PostgreSQL database for restore. Supply the original
key material as AUTH_SECRET and keep the backup secret in private storage.
For loopback HTTP OAuth development, use --dev-consumer-oauth.
`)

    return
  }

  if (command === 'backup') {
    await backupCommand(args)

    return
  }

  if (command === 'operator') {
    await operatorCommand(args)

    return
  }

  if (command === 'skills') {
    const [error] = await tryCatch(() => skillSyncCommand(args))
    if (error) {
      throw isOperationError(error)
        ? error
        : new OperationError(
            'SKILL_SYNC_FAILED',
            'Patchbay could not read the Skills input or write to the selected directory.',
          )
    }

    return
  }

  if (command === 'serve') {
    const entry = fileURLToPath(new URL('../../server/dist/runtime/start.js', import.meta.url))
    const child = spawn(process.execPath, [entry, ...args], {
      stdio: 'inherit',
    })

    for (const signal of ['SIGINT', 'SIGTERM'] as const) {
      process.once(signal, () => {
        child.kill(signal)
      })
    }

    const [code] = await once(child, 'exit')
    process.exitCode = typeof code === 'number' ? code : 1

    return
  }

  if (command === 'status') {
    const { values } = parseArgs({
      args,
      options: { url: { type: 'string' }, json: { type: 'boolean' } },
    })
    const [error, status] = await tryCatch(async () => {
      const response = await fetch(
        new URL('/api/installation/status', values.url ?? `http://localhost:${defaultServerPort}`),
        { signal: AbortSignal.timeout(5_000) },
      )

      if (!response.ok) {
        throw new Error('Status request failed')
      }

      const body: unknown = await response.json()

      return installationStatusSchema.parse(body)
    })

    if (error) {
      throw new OperationError(
        'STATUS_UNAVAILABLE',
        'Could not read installation status. Start the server and check --url, network reachability, and the server version.',
      )
    }

    const setupLine =
      status.setup === 'not-applicable' ? '' : `Installation Operator setup ${status.setup}\n`
    process.stdout.write(
      values.json
        ? `${JSON.stringify(status)}\n`
        : `Ready\n${setupLine}Installation: ${status.installationId}\nCreated: ${status.createdAt}\n`,
    )

    return
  }

  throw new OperationError(
    'COMMAND_INVALID',
    'Run patchbay --help for serving, status, Skills sync, operator setup, and backup commands.',
  )
}

const [error] = await tryCatch(main)
if (error) {
  const failure = isOperationError(error)
    ? error
    : new OperationError(
        'COMMAND_FAILED',
        'Patchbay could not complete the command. Check that the server is running and the options are valid.',
      )
  process.stderr.write(
    `${JSON.stringify({ error: { code: failure.code, message: failure.message } })}\n`,
  )
  process.exitCode = 1
}
