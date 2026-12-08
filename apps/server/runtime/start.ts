import { isOperationError, OperationError, tryCatch } from '@patchbay/utils'
import { readConfiguration, readDevelopmentConfiguration } from './configuration.js'
import { startPostgres } from './postgres-start.js'

async function start() {
  const args = process.argv.slice(2)
  const config = await (args[0] === '--development'
    ? readDevelopmentConfiguration(args.slice(1), process.env)
    : readConfiguration(args, process.env))

  await startPostgres(config)
}

const [error] = await tryCatch(start)
if (error) {
  const failure = isOperationError(error)
    ? error
    : new OperationError(
        'STARTUP_FAILED',
        'Could not start Patchbay. Check the installation configuration and storage.',
      )
  process.stderr.write(
    `${JSON.stringify({ error: { code: failure.code, message: failure.message } })}\n`,
  )
  process.exitCode = 1
}
