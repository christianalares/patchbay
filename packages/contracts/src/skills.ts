import { z } from 'zod'
import { personalClientTargetSchema } from './consumer.js'

export const skillBundleByteLimit = 160 * 1024
export const skillBundleFileLimit = 64
export const skillRootFile = 'SKILL.md'

export const skillAccessSchema = z.enum(['none', 'read', 'write'])
export const skillStatusSchema = z.enum(['enabled', 'disabled'])
export const skillLibraryInputSchema = z.strictObject({
  personalId: z.uuid(),
  skillId: z.uuid().optional(),
  status: skillStatusSchema.default('enabled'),
})
export const clientSkillAccessSchema = personalClientTargetSchema.extend({
  access: skillAccessSchema,
})

export const skillNameSchema = z
  .string()
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
export const skillLocalSyncPrefixSchema = skillNameSchema.max(24).nullable()
export const skillLocalSyncPrefixInputSchema = z.strictObject({
  personalId: z.uuid(),
  prefix: skillLocalSyncPrefixSchema,
})

export function localSkillName(name: string, prefix: string | null) {
  return prefix ? `${prefix}-${name}` : name
}

export const skillDescriptionSchema = z
  .string()
  .refine(
    (value) =>
      !value.includes('\0') &&
      !/\p{Cs}/u.test(value) &&
      value.trim().length > 0 &&
      Array.from(value).length <= 1024,
  )

const skillFileSchema = z.strictObject({
  path: z.string().min(1).max(240),
  encoding: z.enum(['utf-8', 'base64']),
  content: z.string().max(Math.ceil(skillBundleByteLimit / 3) * 4),
})
const skillBundleFilesSchema = z.array(skillFileSchema).min(1).max(skillBundleFileLimit)

const skillSummaryFields = {
  skillId: z.uuid(),
  workspaceId: z.uuid(),
  name: skillNameSchema,
  description: skillDescriptionSchema,
  revision: z.int().positive(),
  enabled: z.boolean(),
}
const skillSummarySchema = z.strictObject({
  ...skillSummaryFields,
  dashboardUrl: z.url(),
})
const skillRevisionSchema = skillSummarySchema.pick({ skillId: true, revision: true })
const skillScopeFields = {
  version: z.literal(1),
  installationId: z.uuid(),
  scopeId: z.string(),
}

export const skillListInputSchema = z.strictObject({
  status: skillStatusSchema.default('enabled'),
  limit: z.int().min(1).max(50).default(20),
  cursor: z.string().optional().describe('Use nextCursor from the preceding page.'),
})
export const skillListOutputSchema = z.strictObject({
  ...skillScopeFields,
  workspaceId: z.uuid(),
  status: skillStatusSchema,
  entries: z.array(skillSummarySchema),
  complete: z.boolean(),
  nextCursor: z.string().optional(),
  localSyncPrefix: skillLocalSyncPrefixSchema,
})
export const skillGetInputSchema = skillRevisionSchema.extend({
  status: skillStatusSchema.default('enabled'),
})
export const skillGetOutputSchema = skillSummarySchema.extend({
  ...skillScopeFields,
  files: skillBundleFilesSchema,
})
export const skillCreateInputSchema = z.strictObject({
  files: skillBundleFilesSchema,
  enabled: z.boolean().default(true),
})
export const skillCreateOutputSchema = skillSummarySchema
export const skillUpdateInputSchema = skillRevisionSchema.extend({
  files: skillBundleFilesSchema,
})
export const skillUpdateOutputSchema = skillSummarySchema

export const skillSetStatusInputSchema = skillRevisionSchema.extend({
  enabled: z.boolean(),
})
export const skillSetStatusOutputSchema = skillSummarySchema
export const dashboardSkillSetStatusSchema = skillSetStatusInputSchema.extend({
  personalId: z.uuid(),
})
export const dashboardSkillDeleteSchema = skillRevisionSchema.extend({
  personalId: z.uuid(),
})

export type SkillFile = z.infer<typeof skillFileSchema>
export type SkillAccess = z.infer<typeof skillAccessSchema>
export type SkillStatus = z.infer<typeof skillStatusSchema>
export type SkillSummary = z.infer<typeof skillSummarySchema>
