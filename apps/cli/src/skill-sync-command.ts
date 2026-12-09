import { realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { OperationError, tryCatch } from '@patchbay/utils'
import { z } from 'zod'
import {
  skillSyncManifestName,
  skillSyncManifestSchema,
  skillSyncSourceKey,
} from './skill-sync-evidence.js'
import {
  ensureDirectory,
  inspectPath,
  publishSkillSync,
  readSkillSyncFile,
  saveSkillSyncSettings,
  withSkillSyncLock,
} from './skill-sync-files.js'
import { verifySkillSyncInput } from './skill-sync-input.js'
import { planInitialSkillSync } from './skill-sync-plan.js'

const usage = 'patchbay skills sync --from FILE [--directory ABSOLUTE_DIRECTORY]'
const directorySchema = z
  .string()
  .refine((path) => isAbsolute(path) && resolve(path) !== dirname(resolve(path)))
const settingsSchema = z.strictObject({
  version: z.literal(1),
  directory: directorySchema,
  sources: z.array(skillSyncSourceKey),
})

async function parseJson<T>(text: string, schema: z.ZodType<T>, message: string) {
  const [error, parsed] = await tryCatch(() => schema.parse(JSON.parse(text)))
  if (error) {
    throw new OperationError('SKILL_SYNC_FILE_INVALID', message)
  }

  return parsed
}

async function configuredDirectory(
  explicit: string | undefined,
  home: string,
  saved?: z.infer<typeof settingsSchema>,
) {
  if (explicit) {
    if (!directorySchema.safeParse(explicit).success) {
      throw new OperationError(
        'SKILL_SYNC_DIRECTORY_INVALID',
        'Pass an absolute user-level Skills directory.',
      )
    }

    return ensureDirectory(resolve(explicit))
  }

  if (saved) {
    const info = await inspectPath(saved.directory)
    if (!info?.isDirectory()) {
      throw new OperationError(
        'SKILL_SYNC_DIRECTORY_CHANGED',
        'The configured Skills directory is missing or has changed. Select a directory with --directory.',
      )
    }

    const canonical = await realpath(saved.directory)
    if (canonical !== saved.directory) {
      throw new OperationError(
        'SKILL_SYNC_DIRECTORY_CHANGED',
        'The configured Skills directory no longer matches its saved path.',
      )
    }

    return canonical
  }

  const agents = await ensureDirectory(join(home, '.agents'))
  return ensureDirectory(join(agents, 'skills'))
}

async function skillSyncConfiguration() {
  const home = homedir()
  const config = join(home, '.config')
  const folder = join(config, 'patchbay')
  const path = join(folder, 'authored-skills.json')
  for (const directory of [config, folder]) {
    const info = await inspectPath(directory)
    if (info && !info.isDirectory()) {
      throw new OperationError(
        'SKILL_SYNC_DIRECTORY_INVALID',
        'Use regular directories for the authored Skills settings.',
      )
    }
  }

  const text = await readSkillSyncFile(path)
  const saved =
    text === undefined
      ? undefined
      : await parseJson(text, settingsSchema, 'The authored Skills settings are invalid.')

  return {
    home,
    saved,
    async save(directory: string, sources: string[]) {
      await ensureDirectory(config)
      const canonical = await ensureDirectory(folder)
      await saveSkillSyncSettings(
        canonical,
        join(canonical, 'authored-skills.json'),
        `${JSON.stringify({ version: 1, directory, sources }, null, 2)}\n`,
      )
    },
  }
}

export async function skillSyncCommand([command, ...args]: string[]) {
  if (command === '--help' || (command === 'sync' && args[0] === '--help')) {
    process.stdout.write(`${usage}\n`)
    return
  }

  const [error, parsed] = await tryCatch(() => {
    return parseArgs({
      args,
      options: {
        from: { type: 'string' },
        directory: { type: 'string' },
        'remove-source': { type: 'string', multiple: true },
      },
    })
  })
  if (error || command !== 'sync' || !parsed.values.from || parsed.values.directory === '') {
    throw new OperationError('COMMAND_INVALID', `Use ${usage}.`)
  }

  const { values } = parsed
  if (values['remove-source']?.length) {
    throw new OperationError(
      'SKILL_SYNC_RECONCILIATION_REQUIRED',
      'Removing a configured source requires managed Skills reconciliation.',
    )
  }

  const text = await readSkillSyncFile(resolve(parsed.values.from))
  if (text === undefined) {
    throw new OperationError('SKILL_SYNC_INPUT_INVALID', 'The Skills sync input file is missing.')
  }

  const raw = await parseJson(text, z.unknown(), 'The Skills sync input file is invalid JSON.')
  const input = await verifySkillSyncInput(raw)
  const unavailable = [...input.unavailable]
  if (!input.sources.length) {
    process.stdout.write(
      `${JSON.stringify({ installed: [], unchanged: [], conflicts: [], unavailable })}\n`,
    )
    process.exitCode = Number(unavailable.length > 0)

    return
  }

  const configuration = await skillSyncConfiguration()
  const directory = await configuredDirectory(
    values.directory,
    configuration.home,
    configuration.saved,
  )
  const result = await withSkillSyncLock(directory, async (assertRoot) => {
    const beforeText = await readSkillSyncFile(skillSyncManifestName)
    const before =
      beforeText === undefined
        ? null
        : await parseJson(beforeText, skillSyncManifestSchema, 'The Skills manifest is invalid.')
    if (before && before.directory !== directory) {
      throw new OperationError(
        'SKILL_SYNC_DIRECTORY_CHANGED',
        'The Skills manifest belongs to another destination.',
      )
    }

    const plan = await planInitialSkillSync(directory, before, input.sources)
    if (plan.accepted) {
      await publishSkillSync({
        before,
        beforeText,
        after: plan.after,
        installs: plan.installs,
        assertRoot,
      })

      const savedKeys =
        configuration.saved?.directory === directory ? configuration.saved.sources : []
      const selectedKeys = new Set([
        ...savedKeys,
        ...plan.after.sources.map(({ sourceKey }) => sourceKey),
        ...unavailable.map(({ sourceKey }) => sourceKey),
      ])
      await configuration.save(directory, [...selectedKeys].sort())
    }

    return plan
  })

  unavailable.push(...result.unavailable)
  const { conflicts, installs, unchanged } = result
  process.stdout.write(
    `${JSON.stringify({ directory, installed: installs.map(({ evidence }) => evidence), unchanged, conflicts, unavailable })}\n`,
  )
  process.exitCode = Number(conflicts.length + unavailable.length > 0)
}
