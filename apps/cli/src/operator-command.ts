import { parseArgs } from 'node:util'
import {
  openInstallation,
  openPostgresInstallation,
  readStorageConfiguration,
  storageCapabilityUnavailable,
} from '@patchbay/services'
import { OperationError, tryCatch } from '@patchbay/utils'
import { openPrivateOutput, writeOutput, writePrivateFile } from './secret-output.js'

export async function operatorCommand(args: string[]) {
  const [operation, ...flags] = args
  const { values } = parseArgs({
    args: flags,
    options: {
      'data-dir': { type: 'string' },
      output: { type: 'string' },
      email: { type: 'string' },
      'public-signup': { type: 'string' },
      json: { type: 'boolean' },
    },
  })
  const storage = readStorageConfiguration(process.env)
  const directory = values['data-dir']
  const publicSignup = values['public-signup']
  const requiresDirectory = storage.kind === 'sqlite' || !storage.key

  if (
    ((requiresDirectory || directory !== undefined) && !directory?.trim()) ||
    !['setup', 'recover', 'signup', 'invite'].includes(operation ?? '') ||
    (operation !== 'signup' && publicSignup !== undefined) ||
    (operation === 'invite'
      ? !values.email || values.output !== undefined
      : values.email !== undefined) ||
    (operation === 'signup' &&
      (values.output !== undefined || (publicSignup !== 'on' && publicSignup !== 'off')))
  ) {
    throw new OperationError(
      'COMMAND_INVALID',
      'Stop Patchbay and use operator setup [--data-dir PATH] [--output PRIVATE_FILE], operator recover --data-dir PATH, operator signup [--data-dir PATH] --public-signup on|off, or operator invite [--data-dir PATH] --email ADDRESS.',
    )
  }

  if (
    (operation === 'setup' || operation === 'recover') &&
    !values.output &&
    (!process.stdout.isTTY || values.json)
  ) {
    throw new OperationError(
      'SECRET_OUTPUT_REQUIRED',
      'Choose a new private --output PATH file for the code. Ordinary JSON never includes secrets.',
    )
  }

  if (storage.kind === 'postgresql' && operation === 'recover') {
    throw storageCapabilityUnavailable()
  }
  const mode = operation === 'setup' ? 'initialize' : 'existing'
  const installation = await (storage.kind === 'postgresql'
    ? openPostgresInstallation(
        directory,
        storage.connectionString,
        mode,
        storage.key,
        operation === 'invite' ? 'shared-command' : 'maintenance',
      )
    : openInstallation(directory ?? '', { collaborative: mode }))
  try {
    if (!installation.operatorSetup) {
      throw new OperationError(
        'INSTALLATION_MODE',
        'Select a collaborative installation data directory.',
      )
    }

    if (operation === 'invite') {
      const invite = await installation.operatorSetup.invite(values.email)
      process.stdout.write(
        values.json
          ? `${JSON.stringify(invite)}\n`
          : `Invited ${invite.email} until ${invite.expiresAt}. Share your dashboard sign-in URL with the recipient.\n`,
      )

      return
    }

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

    const purpose = operation === 'setup' ? 'setup' : 'recovery'
    const result = await installation.operatorSetup.issue(purpose, async (code) => {
      const [error] = await tryCatch(async () => {
        const file = await openPrivateOutput(values.output)
        try {
          if (file) {
            await writePrivateFile(file, code)
          } else {
            await writeOutput(`Private ${purpose} code (shown once): ${code}\n`)
          }
        } finally {
          await file?.close()
        }
      })

      if (error) {
        throw new OperationError(
          purpose === 'setup' ? 'SETUP_OUTPUT_FAILED' : 'RECOVERY_OUTPUT_FAILED',
          `The private ${purpose} code could not be delivered. The previous ${purpose} proof was preserved. Retry with a new private output file.`,
        )
      }
    })

    const metadata = {
      mode: 'collaborative',
      setup: purpose === 'setup' ? 'required' : 'complete',
      expiresAt: result.expiresAt,
    }
    process.stdout.write(
      values.json
        ? `${JSON.stringify(metadata)}\n`
        : `Start Patchbay, then open /${purpose} on its configured origin. The private code expires at ${result.expiresAt}.\n`,
    )
  } finally {
    await installation.close()
  }
}
