import { parseArgs } from 'node:util'
import { openPostgresInstallation, readStorageConfiguration } from '@patchbay/services'
import { OperationError, tryCatch } from '@patchbay/utils'
import { openPrivateOutput, writeOutput, writePrivateFile } from './secret-output.js'

export async function operatorCommand(args: string[]) {
  const [operation, ...flags] = args
  const { values } = parseArgs({
    args: flags,
    options: {
      output: { type: 'string' },
      'public-signup': { type: 'string' },
      json: { type: 'boolean' },
    },
  })
  const storage = readStorageConfiguration(process.env)
  const publicSignup = values['public-signup']

  if (
    (operation !== 'setup' && operation !== 'signup') ||
    (operation !== 'signup' && publicSignup !== undefined) ||
    (operation === 'signup' &&
      (values.output !== undefined || (publicSignup !== 'on' && publicSignup !== 'off')))
  ) {
    throw new OperationError(
      'COMMAND_INVALID',
      'Stop Patchbay and use operator setup [--output PRIVATE_FILE] or operator signup --public-signup on|off.',
    )
  }

  if (operation !== 'signup' && !values.output && (!process.stdout.isTTY || values.json)) {
    throw new OperationError(
      'SECRET_OUTPUT_REQUIRED',
      'Choose a new private --output PATH file for the code. Ordinary JSON never includes secrets.',
    )
  }

  const mode = operation === 'setup' ? 'initialize' : 'existing'
  const installation = await openPostgresInstallation(storage.connectionString, storage.key, mode)
  try {
    if (operation === 'signup') {
      const settings = await installation.operatorSetup.configurePublicSignup({
        publicSignup: publicSignup === 'on',
      })
      process.stdout.write(
        values.json
          ? `${JSON.stringify(settings)}\n`
          : `Public signup is ${publicSignup}. Start Patchbay to apply the setting.\n`,
      )

      return
    }

    const result = await installation.operatorSetup.issue('setup', async (code) => {
      const [error] = await tryCatch(async () => {
        const file = await openPrivateOutput(values.output)
        try {
          if (file) {
            await writePrivateFile(file, code)
          } else {
            await writeOutput(`Private setup code (shown once): ${code}\n`)
          }
        } finally {
          await file?.close()
        }
      })

      if (error) {
        throw new OperationError(
          'SETUP_OUTPUT_FAILED',
          `The private setup code could not be delivered. The previous setup proof was preserved. Retry with a new private output file.`,
        )
      }
    })

    const metadata = {
      mode: 'collaborative',
      setup: 'required',
      expiresAt: result.expiresAt,
    }
    process.stdout.write(
      values.json
        ? `${JSON.stringify(metadata)}\n`
        : `Start Patchbay, then open /setup on its configured origin. The private code expires at ${result.expiresAt}.\n`,
    )
  } finally {
    await installation.close()
  }
}
