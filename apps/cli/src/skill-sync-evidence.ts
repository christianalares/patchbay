import {
  skillBundleFileLimit,
  skillLocalSyncPrefixSchema,
  skillNameSchema,
  skillRootFile,
} from '@patchbay/contracts'
import { z } from 'zod'

export const skillSyncSourceKey = z
  .string()
  .min(1)
  .max(256)
  .refine((value) => !/\p{Cc}/u.test(value))
const fileEvidence = z.strictObject({
  path: z.string().min(1).max(240),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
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
      const paths = new Set(files.map(({ path }) => path))
      return paths.size === files.length && paths.has(skillRootFile)
    }),
})
const source = z.strictObject({
  sourceKey: skillSyncSourceKey,
  installationId: z.uuid(),
  scopeId: z.string().min(1),
  workspaceId: z.uuid(),
  localSyncPrefix: skillLocalSyncPrefixSchema,
  entries: z
    .array(contribution)
    .refine(
      (entries) =>
        new Set(entries.map(({ skillId }) => skillId.toLowerCase())).size === entries.length,
    ),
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
  sources: z
    .array(source)
    .refine(
      (sources) => new Set(sources.map(({ sourceKey }) => sourceKey)).size === sources.length,
    ),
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

export function installedIdentity(installationId: string, skillId: string) {
  return `${installationId.toLowerCase()}:${skillId.toLowerCase()}`
}
