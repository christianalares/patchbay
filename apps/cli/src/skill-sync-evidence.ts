import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import {
  skillBundleFileLimit,
  skillLocalSyncPrefixSchema,
  skillNameSchema,
} from '@patchbay/contracts'
import { isPortableSkillDirectoryName, validateSkillBundlePaths } from '@patchbay/services'
import { z } from 'zod'

export const skillSyncSourceKey = z
  .string()
  .min(1)
  .max(256)
  .refine((value) => !/\p{Cc}/u.test(value))
const sha256Schema = z.string().regex(/^[a-f0-9]{64}$/)
const installedName = z.string().refine(isPortableSkillDirectoryName)
const fileEvidence = z.strictObject({
  path: z.string().min(1).max(240),
  sha256: sha256Schema,
})
const contribution = z.strictObject({
  skillId: z.uuid(),
  name: skillNameSchema,
  revision: z.int().positive(),
  path: installedName.nullable(),
  files: z
    .array(fileEvidence)
    .min(1)
    .max(skillBundleFileLimit)
    .refine((files) => {
      try {
        validateSkillBundlePaths(files.map(({ path }) => path))
        return true
      } catch {
        return false
      }
    }),
})
const sourceAuthority = z.strictObject({
  sourceKey: skillSyncSourceKey,
  installationId: z.uuid(),
  scopeId: z.string().min(1),
  workspaceId: z.uuid(),
})
const source = sourceAuthority.extend({
  localSyncPrefix: skillLocalSyncPrefixSchema,
  entries: z.array(contribution).refine((entries) => {
    return new Set(entries.map(({ skillId }) => skillId.toLowerCase())).size === entries.length
  }),
})
const installed = contribution.omit({ name: true }).extend({
  installationId: z.uuid(),
  path: installedName,
})

export const skillSyncManifestName = '.patchbay-skills.json'
export const skillSyncJournalName = '.patchbay-skills-pending.json'
const withdrawal = installed.pick({ installationId: true, skillId: true }).extend({
  authorities: z.array(sourceAuthority).min(1),
})
export const skillSyncManifestSchema = z
  .strictObject({
    version: z.literal(1),
    directory: z.string(),
    sources: z.array(source).refine((sources) => {
      return new Set(sources.map(({ sourceKey }) => sourceKey)).size === sources.length
    }),
    installed: z.array(installed).refine((skills) => {
      const identities = new Set(skills.map(skillIdentity))
      const paths = new Set(skills.map(({ path }) => path))
      return identities.size === skills.length && paths.size === skills.length
    }),
    withdrawals: z.array(withdrawal).min(1).optional(),
  })
  .refine(({ installed, withdrawals = [] }) => {
    const identities = new Set(installed.map(skillIdentity))
    const withdrawn = new Set(withdrawals.map(skillIdentity))
    return (
      withdrawn.size === withdrawals.length &&
      withdrawals.every((entry) => {
        return (
          identities.has(skillIdentity(entry)) &&
          entry.authorities.every(({ installationId }) => {
            return installationId === entry.installationId
          })
        )
      })
    )
  })

export type SkillContribution = z.infer<typeof contribution>
export type SkillSourceEvidence = z.infer<typeof source>
export type SkillSourceAuthority = z.infer<typeof sourceAuthority>
export type SkillWithdrawal = z.infer<typeof withdrawal>
export type InstalledSkill = z.infer<typeof installed>
export type SkillSyncManifest = z.infer<typeof skillSyncManifestSchema>

export function skillManifest(
  directory: string,
  sources: SkillSourceEvidence[],
  installed: InstalledSkill[],
  withdrawals: SkillWithdrawal[],
): SkillSyncManifest {
  const identities = new Set(installed.map(skillIdentity))
  const pending = withdrawals.filter((skill) => identities.has(skillIdentity(skill)))
  return {
    version: 1,
    directory,
    sources,
    installed,
    ...(pending.length ? { withdrawals: pending } : {}),
  }
}

const actionSchema = z.strictObject({ before: installed.nullable(), after: installed.nullable() })
export type SkillActionEvidence = z.infer<typeof actionSchema>

export const skillDirectoryIdentitySchema = z.strictObject({
  device: z.number(),
  inode: z.number(),
})
export type SkillDirectoryIdentity = z.infer<typeof skillDirectoryIdentitySchema>

export function changesSkillFiles({ before, after }: SkillActionEvidence) {
  return before?.path !== after?.path || !isDeepStrictEqual(before?.files, after?.files)
}

export function withSkillAction(installed: InstalledSkill[], action: SkillActionEvidence) {
  const { before, after } = action
  if (!before) {
    return after ? [...installed, after] : installed
  }
  return installed.flatMap((skill) => {
    if (skillIdentity(skill) !== skillIdentity(before)) {
      return [skill]
    }
    return after ? [after] : []
  })
}

export const skillSyncJournalSchema = z
  .strictObject({
    version: z.literal(2),
    stageId: z.uuid(),
    before: skillSyncManifestSchema.nullable(),
    beforeHash: sha256Schema.nullable(),
    after: skillSyncManifestSchema,
    action: actionSchema,
    beforeTree: skillDirectoryIdentitySchema.nullable(),
    stageTree: skillDirectoryIdentitySchema.nullable(),
    restored: z.strictObject({ tree: skillDirectoryIdentitySchema.nullable() }).optional(),
  })
  .refine(({ before, beforeHash, after, action, beforeTree, stageTree }) => {
    const skill = action.before ?? action.after
    const changesFiles = changesSkillFiles(action)
    if (
      !skill ||
      (before === null) !== (beforeHash === null) ||
      (before && before.directory !== after.directory) ||
      (action.after && skillIdentity(action.after) !== skillIdentity(skill)) ||
      !!beforeTree !== (!!action.before && changesFiles) ||
      !!stageTree !== (!!action.after && changesFiles) ||
      isDeepStrictEqual(action.before, action.after)
    ) {
      return false
    }

    const previous = before?.installed.find(
      (entry) => skillIdentity(entry) === skillIdentity(skill),
    )
    return (
      isDeepStrictEqual(previous ?? null, action.before) &&
      isDeepStrictEqual(withSkillAction(before?.installed ?? [], action), after.installed)
    )
  })

export type SkillSyncJournal = z.infer<typeof skillSyncJournalSchema>

export const skillSyncCycleSchema = z
  .strictObject({
    version: z.literal(3),
    stageId: z.uuid(),
    before: skillSyncManifestSchema,
    beforeHash: sha256Schema,
    after: skillSyncManifestSchema,
    moves: z
      .array(
        actionSchema.extend({
          before: installed,
          after: installed,
          beforeTree: skillDirectoryIdentitySchema,
          stageTree: skillDirectoryIdentitySchema,
        }),
      )
      .min(2),
    phase: z.discriminatedUnion('state', [
      z.strictObject({ state: z.enum(['staging', 'publishing', 'rollback']) }),
      z.strictObject({
        state: z.literal('restored'),
        trees: z.array(skillDirectoryIdentitySchema),
      }),
    ]),
  })
  .refine(({ before, after, moves, phase }) => {
    if (
      before.directory !== after.directory ||
      (phase.state === 'restored' && phase.trees.length !== moves.length)
    ) {
      return false
    }

    const previous = new Map(before.installed.map((skill) => [skill.path, skill]))
    const paths = new Set(moves.map((move) => move.before.path))
    return (
      paths.size === moves.length &&
      moves.every((move, index) => {
        const successor = moves[(index + 1) % moves.length]
        return (
          skillIdentity(move.before) === skillIdentity(move.after) &&
          successor?.after.path === move.before.path &&
          isDeepStrictEqual(previous.get(move.before.path), move.before)
        )
      }) &&
      isDeepStrictEqual(moves.reduce(withSkillAction, before.installed), after.installed)
    )
  })

export type SkillSyncCycle = z.infer<typeof skillSyncCycleSchema>

export function hashSyncBytes(contents: string | Buffer) {
  return createHash('sha256').update(contents).digest('hex')
}

export function skillIdentity({
  installationId,
  skillId,
}: Pick<InstalledSkill, 'installationId' | 'skillId'>) {
  return installedIdentity(installationId, skillId)
}

export function installedIdentity(installationId: string, skillId: string) {
  return `${installationId.toLowerCase()}:${skillId.toLowerCase()}`
}
