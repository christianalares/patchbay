import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import {
  skillBundleFileLimit,
  skillLocalSyncPrefixSchema,
  skillNameSchema,
} from '@patchbay/contracts'
import { validateSkillBundlePaths } from '@patchbay/services'
import { z } from 'zod'

export const skillSyncSourceKey = z
  .string()
  .min(1)
  .max(256)
  .refine((value) => !/\p{Cc}/u.test(value))
const sha256Schema = z.string().regex(/^[a-f0-9]{64}$/)
const fileEvidence = z.strictObject({
  path: z.string().min(1).max(240),
  sha256: sha256Schema,
})
const contribution = z.strictObject({
  skillId: z.uuid(),
  name: skillNameSchema,
  revision: z.int().positive(),
  path: skillNameSchema.nullable(),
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
const source = z.strictObject({
  sourceKey: skillSyncSourceKey,
  installationId: z.uuid(),
  scopeId: z.string().min(1),
  workspaceId: z.uuid(),
  localSyncPrefix: skillLocalSyncPrefixSchema,
  entries: z.array(contribution).refine((entries) => {
    return new Set(entries.map(({ skillId }) => skillId.toLowerCase())).size === entries.length
  }),
})
const installed = contribution.omit({ name: true }).extend({
  installationId: z.uuid(),
  path: skillNameSchema,
})

export const skillSyncManifestName = '.patchbay-skills.json'
export const skillSyncJournalName = '.patchbay-skills-pending.json'
export const skillSyncManifestSchema = z.strictObject({
  version: z.literal(1),
  directory: z.string(),
  sources: z.array(source).refine((sources) => {
    return new Set(sources.map(({ sourceKey }) => sourceKey)).size === sources.length
  }),
  installed: z.array(installed).refine((skills) => {
    const identities = new Set(
      skills.map(({ installationId, skillId }) => installedIdentity(installationId, skillId)),
    )
    const paths = new Set(skills.map(({ path }) => path))
    return identities.size === skills.length && paths.size === skills.length
  }),
})

export type SkillContribution = z.infer<typeof contribution>
export type SkillSourceEvidence = z.infer<typeof source>
export type InstalledSkill = z.infer<typeof installed>
export type SkillSyncManifest = z.infer<typeof skillSyncManifestSchema>

const actionSchema = z.strictObject({ before: installed.nullable(), after: installed.nullable() })
export type SkillActionEvidence = z.infer<typeof actionSchema>

const directoryIdentitySchema = z.strictObject({ device: z.number(), inode: z.number() })
export type SkillDirectoryIdentity = z.infer<typeof directoryIdentitySchema>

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
    beforeTree: directoryIdentitySchema.nullable(),
    stageTree: directoryIdentitySchema.nullable(),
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

export function hashSyncBytes(contents: string | Buffer) {
  return createHash('sha256').update(contents).digest('hex')
}

export function skillIdentity({ installationId, skillId }: InstalledSkill) {
  return installedIdentity(installationId, skillId)
}

export function installedIdentity(installationId: string, skillId: string) {
  return `${installationId.toLowerCase()}:${skillId.toLowerCase()}`
}
