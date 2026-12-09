import { realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { OperationError, tryCatch } from '@patchbay/utils'
import { z } from 'zod'
import { publishSkillCycle } from './skill-sync-cycle.js'
import {
  type InstalledSkill,
  skillIdentity,
  skillManifest,
  skillSyncManifestName,
  skillSyncManifestSchema,
  skillSyncSourceKey,
} from './skill-sync-evidence.js'
import {
  ensureDirectory,
  inspectPath,
  readSkillSyncFile,
  saveSkillSyncSettings,
} from './skill-sync-files.js'
import { verifySkillSyncInput } from './skill-sync-input.js'
import { withSkillSyncLock } from './skill-sync-lock.js'
import {
  pendingSkillAuthority,
  planSkillSync,
  type SkillConflict,
  selectSkillSources,
} from './skill-sync-plan.js'
import { publishManifest, publishSkillAction, recoverSkillSync } from './skill-sync-publication.js'
import { installedFilesMatch } from './skill-sync-tree.js'

export const skillSyncUsage =
  'patchbay skills sync --from FILE [--directory ABSOLUTE_DIRECTORY] [--remove-source KEY] [--rebind-source KEY]'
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

function localChange({ skillId, path }: InstalledSkill): SkillConflict {
  return { skillId, path, reason: 'The managed skill has local changes or is missing.' }
}

export async function skillSyncCommand([command, ...args]: string[]) {
  if (command === '--help' || (command === 'sync' && args[0] === '--help')) {
    process.stdout.write(`${skillSyncUsage}\n`)
    return
  }

  const [error, parsed] = await tryCatch(() => {
    return parseArgs({
      args,
      options: {
        from: { type: 'string' },
        directory: { type: 'string' },
        'remove-source': { type: 'string', multiple: true },
        'rebind-source': { type: 'string', multiple: true },
      },
    })
  })
  if (error || command !== 'sync' || !parsed.values.from || parsed.values.directory === '') {
    throw new OperationError('COMMAND_INVALID', `Use ${skillSyncUsage}.`)
  }

  const { values } = parsed
  const text = await readSkillSyncFile(resolve(parsed.values.from))
  if (text === undefined) {
    throw new OperationError('SKILL_SYNC_INPUT_INVALID', 'The Skills sync input file is missing.')
  }

  const raw = await parseJson(text, z.unknown(), 'The Skills sync input file is invalid JSON.')
  const input = await verifySkillSyncInput(raw)
  const remove = new Set(values['remove-source'])
  const rebind = new Set(values['rebind-source'])
  const complete = new Set(input.sources.map(({ binding }) => binding.sourceKey))
  if (
    [...remove].some(
      (key) => !skillSyncSourceKey.safeParse(key).success || complete.has(key) || rebind.has(key),
    ) ||
    [...rebind].some((key) => !complete.has(key))
  ) {
    throw new OperationError(
      'SKILL_SYNC_SOURCE_INVALID',
      'Supply a complete catalog for each source to rebind and omit complete catalogs for sources to remove.',
    )
  }

  const selection = { incoming: input.sources, remove, rebind }
  const unavailable = input.unavailable.filter(({ sourceKey }) => !remove.has(sourceKey))
  const configuration = await skillSyncConfiguration()
  const requested = values.directory ?? configuration.saved?.directory
  if (!input.sources.length && !remove.size && (!requested || !(await inspectPath(requested)))) {
    process.stdout.write(
      `${JSON.stringify({ installed: [], removed: [], unchanged: [], conflicts: [], unavailable })}\n`,
    )
    process.exitCode = Number(unavailable.length > 0)

    return
  }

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

    let current = await recoverSkillSync(
      directory,
      { manifest: before, text: beforeText },
      (pending) => pendingSkillAuthority(pending, selection),
      assertRoot,
    )

    const selected = selectSkillSources(current.manifest?.sources ?? [], selection)
    const plan = planSkillSync(current.manifest, selected)
    const { conflicts } = plan
    const installed: InstalledSkill[] = []
    const removed: InstalledSkill[] = []
    const unchanged: InstalledSkill[] = []
    for (const skill of plan.unchanged) {
      if (await installedFilesMatch(skill)) {
        unchanged.push(skill)
      } else {
        conflicts.push(localChange(skill))
      }
    }

    for (const group of plan.actions) {
      const conflictCount = conflicts.length
      const vacating = new Map(
        group.flatMap(({ before }) => {
          return before ? [[before.path, skillIdentity(before)] as const] : []
        }),
      )
      for (const { before, after } of group) {
        if (before && !(await installedFilesMatch(before))) {
          conflicts.push(localChange(before))
          continue
        }
        if (after && after.path !== before?.path) {
          const owner = current.manifest?.installed.find((skill) => skill.path === after.path)
          const ownedByGroup = owner && skillIdentity(owner) === vacating.get(after.path)
          if (!ownedByGroup && (owner || (await inspectPath(after.path)))) {
            conflicts.push({
              skillId: after.skillId,
              path: after.path,
              reason: 'The local path is occupied.',
            })
          }
        }
      }

      const [action] = group
      if (!action || conflicts.length !== conflictCount) {
        continue
      }

      const publication = {
        directory,
        current,
        sources: selected.sources,
        withdrawals: plan.withdrawals,
        assertRoot,
      }
      current =
        group.length === 1
          ? await publishSkillAction({ ...publication, action })
          : await publishSkillCycle({ ...publication, actions: group })
      for (const { before, after } of group) {
        if (after) {
          installed.push(after)
        } else if (before) {
          removed.push(before)
        }
      }
    }

    if (selected.accepted.length || (remove.size && current.manifest)) {
      await publishManifest(
        current,
        skillManifest(
          directory,
          selected.sources,
          current.manifest?.installed ?? [],
          plan.withdrawals,
        ),
        assertRoot,
      )
    }

    if (selected.accepted.length || remove.size) {
      const savedKeys =
        configuration.saved?.directory === directory ? configuration.saved.sources : []
      const selectedKeys = new Set([
        ...savedKeys,
        ...selected.sources.map(({ sourceKey }) => sourceKey),
        ...unavailable.map(({ sourceKey }) => sourceKey),
      ])
      for (const key of remove) {
        selectedKeys.delete(key)
      }
      await configuration.save(directory, [...selectedKeys].sort())
    }

    unavailable.push(...selected.unavailable)
    return { installed, removed, unchanged, conflicts }
  })

  process.stdout.write(`${JSON.stringify({ directory, ...result, unavailable })}\n`)
  process.exitCode = Number(result.conflicts.length + unavailable.length > 0)
}
