import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { readServerConfiguration, requireSqliteStorage } from '@patchbay/services'
import { OperationError, tryCatch } from '@patchbay/utils'
import { createServiceManager } from './service-manager.js'

export async function serviceCommand(args: string[]) {
  const [operation, ...flags] = args
  const [error, parsed] = await tryCatch(() => {
    return parseArgs({
      args: flags,
      tokens: true,
      options: {
        'service-dir': { type: 'string' },
        'data-dir': { type: 'string' },
        'slackcli-file': { type: 'string' },
        host: { type: 'string' },
        port: { type: 'string' },
        origin: { type: 'string' },
        'public-origin': { type: 'string' },
        'public-access-group': { type: 'string' },
        'public-bot': { type: 'string' },
        'public-port': { type: 'string' },
        'activity-trusted-proxies': { type: 'string' },
        'dev-consumer-oauth': { type: 'boolean' },
        'dev-upstream-oauth': { type: 'boolean' },
        'dev-catalog': { type: 'boolean' },
        url: { type: 'string' },
        profile: { type: 'string' },
        json: { type: 'boolean' },
      },
    })
  })

  if (error) {
    throw new OperationError(
      'COMMAND_INVALID',
      'Use service install/status/start/stop/restart/uninstall with documented local options.',
    )
  }

  const values = parsed.values

  if (values.url !== undefined || values.profile !== undefined) {
    throw new OperationError(
      'LOCAL_ONLY',
      "Native service controls require local host access. --url and remote profiles cannot manage the caller's host.",
    )
  }

  if (
    !operation ||
    !['install', 'status', 'start', 'stop', 'restart', 'uninstall'].includes(operation)
  ) {
    throw new OperationError(
      'COMMAND_INVALID',
      'Use service install, status, start, stop, restart or uninstall.',
    )
  }

  const manager = createServiceManager()
  const serviceDir = resolve(values['service-dir'] ?? join(homedir(), '.patchbay-service'))

  const startupFlags: string[] = []
  for (const token of parsed.tokens) {
    if (token.kind !== 'option' || ['service-dir', 'url', 'profile', 'json'].includes(token.name)) {
      continue
    }

    startupFlags.push(token.rawName)
    if (token.value !== undefined) {
      startupFlags.push(token.value)
    }
  }

  if (operation !== 'install' && startupFlags.length !== 0) {
    throw new OperationError(
      'COMMAND_INVALID',
      'Startup options belong to service install. Uninstall and reinstall to change service configuration; installation data is preserved.',
    )
  }

  const config =
    operation === 'install' ? await readServerConfiguration(startupFlags, process.env) : undefined
  if (config) {
    requireSqliteStorage(config.storage)
  }
  const receipt = await manager.run(operation, serviceDir, config)

  process.stdout.write(
    values.json
      ? `${JSON.stringify(receipt)}\n`
      : `Service ${receipt.state}\nInstalled: ${receipt.installed}\nLoaded: ${receipt.loaded}\nRunning: ${receipt.running}\nReady: ${receipt.ready}\nLabel: ${receipt.label}\n`,
  )
}
