import { z } from 'zod'
import { personalClientTargetSchema } from './consumer.js'

export const skillBundleByteLimit = 160 * 1024
export const skillBundleFileLimit = 64
export const skillRootFile = 'SKILL.md'
export const skillInstallFormat = 'install-v1'
export const skillInstallIncompatibleCode = 'SKILL_INSTALL_INCOMPATIBLE'

export const skillAccessSchema = z.enum(['none', 'read', 'write'])
export const skillStatusSchema = z.enum(['enabled', 'disabled'])
export const skillLibraryInputSchema = z.strictObject({
  personalId: z.uuid(),
  skillId: z.uuid().optional(),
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

export function isWindowsDeviceName(name: string) {
  return /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³]|CONIN\$|CONOUT\$)$/i.test(name)
}

const skillLocalSyncNameSchema = skillNameSchema.refine((name) => !isWindowsDeviceName(name))

export function localSkillName(name: string, prefix: string | null) {
  const proposed = prefix ? `${prefix}-${name}` : name
  const parsed = skillLocalSyncNameSchema.safeParse(proposed)
  return parsed.success ? parsed.data : null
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

const legacyScopeIdSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/)
const legacyScopeBatchLimit = 64

export const skillSyncInputSchema = z.strictObject({
  legacyScopeIds: z
    .array(legacyScopeIdSchema)
    .min(1)
    .max(legacyScopeBatchLimit)
    .optional()
    .describe('Check the old ownership markers of verified local copies in the Enabled catalog.'),
})
export const skillSyncOutputSchema = z.strictObject({
  version: z.literal(1),
  steps: z.array(z.string()),
  checksum: z.string(),
  legacyScopes: z
    .strictObject({
      scopeId: z.string(),
      matchedScopeIds: z.array(legacyScopeIdSchema).max(legacyScopeBatchLimit),
    })
    .optional(),
})
export const skillListInputSchema = z.strictObject({
  status: skillStatusSchema.default('enabled'),
  limit: z.int().min(1).max(50).default(20),
  cursor: z.string().optional().describe('Use nextCursor from the preceding page.'),
})
const skillCatalogPageSchema = z.strictObject({
  ...skillScopeFields,
  workspaceId: z.uuid(),
  complete: z.boolean(),
  nextCursor: z.string().optional(),
  localSyncPrefix: skillLocalSyncPrefixSchema,
})
export const skillListOutputSchema = z.discriminatedUnion('status', [
  skillCatalogPageSchema.extend({
    status: z.literal('enabled'),
    entries: z.array(
      skillSummarySchema.extend({ localSyncName: skillLocalSyncNameSchema.nullable() }),
    ),
  }),
  skillCatalogPageSchema.extend({
    status: z.literal('disabled'),
    entries: z.array(skillSummarySchema),
  }),
])
export const skillGetInputSchema = skillRevisionSchema.extend({
  status: skillStatusSchema.default('enabled'),
  format: z
    .literal(skillInstallFormat)
    .optional()
    .describe('Prepare an Enabled bundle for local installation.'),
})
const skillBundleOutputSchema = skillSummarySchema.extend({
  ...skillScopeFields,
  files: skillBundleFilesSchema,
})
export const skillGetOutputSchema = z.union([
  skillBundleOutputSchema,
  skillBundleOutputSchema.extend({
    format: z.literal(skillInstallFormat),
    localSyncName: skillLocalSyncNameSchema,
    files: z
      .array(skillFileSchema.extend({ content: z.string() }))
      .min(1)
      .max(skillBundleFileLimit),
  }),
])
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
