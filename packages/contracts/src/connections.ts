import { z } from 'zod'

export const connectionAdapterSchema = z.enum(['remote-mcp', 'openapi', 'slack-browser'])
export const connectionCredentialTypeSchema = z.enum([
  'none',
  'bearer',
  'header',
  'oauth',
  'slack-session',
])
export const connectionProtocolVersionSchema = z.enum([
  '2026-07-28',
  '2025-11-25',
  '2025-06-18',
  '2025-03-26',
])

const label = z.string().trim().min(1).max(100)
const secret = z
  .string()
  .min(1)
  .max(4096)
  .refine((value) => {
    return [...value].every((char) => {
      return char.charCodeAt(0) > 31 && char.charCodeAt(0) !== 127
    })
  }, 'Secrets cannot contain control characters.')

const teamResourceSchema = z.string().trim().max(2000)
export const teamCredentialResourceFormSchema = z.object({
  teamResource: teamResourceSchema.optional(),
})

export const teamCredentialControlSchema = z.strictObject({
  resource: teamResourceSchema.min(1),
  independent: z.literal(true),
})

export const connectionCredentialSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('slack-session'),
    secret: secret.optional(),
  }),
  z.strictObject({ type: z.literal('oauth') }),
  z.strictObject({
    type: z.literal('none'),
  }),
  z.strictObject({
    type: z.literal('bearer'),
    secret: secret.optional(),
    teamControl: teamCredentialControlSchema.optional(),
  }),
  z.strictObject({
    type: z.literal('header'),
    headerName: z.string().regex(/^[A-Za-z][A-Za-z0-9-]{0,63}$/),
    secret: secret.optional(),
    teamControl: teamCredentialControlSchema.optional(),
  }),
])

export const connectionSettingsSchema = z.strictObject({
  name: label,
  providerName: z.string().trim().min(1).max(120),
  adapter: connectionAdapterSchema.default('remote-mcp'),
  securityScheme: z.string().max(128).default(''),
  securitySelections: z.record(z.string().max(4096), z.string().max(128)).default({}),
  endpoint: z.url().max(2048),
  network: z.enum(['public', 'internal']),
  allowPlaintextCredentials: z.boolean(),
  protocolVersion: connectionProtocolVersionSchema,
  credential: connectionCredentialSchema,
})

export const connectionIdSchema = z.strictObject({
  id: z.uuid(),
})

export const connectionProbeSchema = connectionIdSchema.extend({
  enableGmailAttachments: z.literal(true).optional(),
})

export const connectionEditSchema = connectionSettingsSchema.extend({
  id: z.uuid(),
  revision: z.int().positive(),
})

export type ConnectionSettings = z.infer<typeof connectionSettingsSchema>
export const connectionRemoveSchema = connectionIdSchema.extend({
  revision: z.int().positive(),
})

const connectionFormInputSchema = connectionSettingsSchema
  .omit({
    credential: true,
  })
  .extend({
    credentialType: connectionCredentialTypeSchema,
    headerName: z.string().max(64),
    secret: z.string().max(4096),
  })
  .extend(teamCredentialResourceFormSchema.shape)

function formCredential(
  input: z.infer<typeof connectionFormInputSchema>,
): ConnectionSettings['credential'] {
  if (input.credentialType === 'none' || input.credentialType === 'oauth') {
    return {
      type: input.credentialType,
    }
  }

  const credentialSecret = input.secret
    ? {
        secret: input.secret,
      }
    : {}
  const teamControl = teamCredentialControlInput(input.teamResource)

  if (input.credentialType === 'bearer') {
    return {
      type: 'bearer',
      ...credentialSecret,
      ...teamControl,
    }
  }

  if (input.credentialType === 'slack-session') {
    return { type: 'slack-session', ...credentialSecret }
  }

  return {
    type: 'header',
    headerName: input.headerName,
    ...credentialSecret,
    ...teamControl,
  }
}

export const connectionFormSchema = connectionFormInputSchema
  .superRefine((input, context) => {
    if (
      input.teamResource?.trim() &&
      (input.credentialType === 'bearer' || input.credentialType === 'header') &&
      !input.secret
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Supply a credential to confirm independent team control.',
        path: ['secret'],
      })
    }
    const parsed = connectionCredentialSchema.safeParse(formCredential(input))
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        context.addIssue({
          code: 'custom',
          message: issue.message,
          path: [issue.path[0] === 'headerName' ? 'headerName' : 'secret'],
        })
      }
    }
  })
  .transform((input): ConnectionSettings => {
    const {
      credentialType: _credentialType,
      headerName: _headerName,
      secret: _secret,
      teamResource: _teamResource,
      ...settings
    } = input

    return {
      ...settings,
      credential: formCredential(input),
    }
  })

export { isReservedUpstreamHeader } from './upstream-headers.js'

export const openapiImportSchema = connectionIdSchema.extend({
  revision: z.int().positive(),
  document: z.string().max(4 * 1024 * 1024),
})

export const openapiImportReceiptSchema = z.object(
  openapiImportSchema.pick({ id: true, revision: true }).shape,
)

export const openapiSecurityChoiceSchema = z.strictObject({
  operationKey: z.string().min(1).max(4096),
  scheme: z.string().max(128),
})

const scopeSourceSchema = z.strictObject({
  id: z.uuid(),
  revision: z.int().positive(),
  label,
  sourceIdentity: label,
  confirmSameSource: z.literal(true),
})
export const connectionScopeAddSchema = scopeSourceSchema.extend({
  credential: connectionCredentialSchema,
})
export const connectionScopeRemoveSchema = connectionRemoveSchema.extend({
  scopeId: z.uuid(),
})
export const connectionScopeReplaceSchema = connectionScopeRemoveSchema.extend({
  credential: connectionCredentialSchema,
})
export const connectionConsolidateSchema = scopeSourceSchema.extend({
  confirmFreezeAccess: z.literal(true),
  sourceId: z.uuid(),
  sourceRevision: z.int().positive(),
})

export const connectionScopeFormSchema = z.strictObject({
  label,
  sourceIdentity: label,
  confirmSameSource: z
    .boolean()
    .refine(
      (value) => value,
      'Confirm that every credential belongs to this same source account or resource.',
    ),
  secret: secret,
})
export const connectionScopeTokenFormSchema = teamCredentialResourceFormSchema
  .strict()
  .extend({ secret })

export function teamCredentialControlInput(resource?: string) {
  const value = resource?.trim()

  return value ? { teamControl: { resource: value, independent: true as const } } : {}
}
export const connectionConsolidateFormSchema = connectionScopeFormSchema
  .omit({ secret: true })
  .extend({
    sourceId: z.uuid(),
    confirmFreezeAccess: z
      .boolean()
      .refine((value) => value, 'Confirm that future tools will require selection.'),
  })
