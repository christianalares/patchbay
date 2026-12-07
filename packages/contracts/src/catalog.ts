import { z } from 'zod'
import {
  isReservedUpstreamHeader,
  teamCredentialControlSchema,
  teamCredentialResourceFormSchema,
} from './connections.js'
import { oauthGuidanceContentsSchema, oauthGuidanceLinkSchema } from './oauth-guidance.js'
import {
  supportsOAuthSetupValues,
  upstreamOAuthPublicSetupSchema,
  upstreamOAuthSetupSchema,
} from './upstream-oauth.js'

export const catalogSlugSchema = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,79}$/)
export const catalogRevisionSchema = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
export const catalogDigestSchema = z.string().regex(/^sha256:[a-f0-9]{64}$/)
export const gmailReadWriteSetupId = 'rest-read-write'
export const gmailAttachmentPath = '/users/{userId}/messages/{messageId}/attachments/{id}'
export const gmailAttachmentToolName = JSON.stringify(['openapi', 'GET', gmailAttachmentPath])
export const catalogTextSchema = z
  .string()
  .max(2000)
  .refine((value) => {
    return [...value].every((character) => {
      const code = character.charCodeAt(0)

      return code === 9 || code === 10 || (code > 31 && code !== 127)
    })
  })
const targetUrl = z
  .url()
  .max(2048)
  .refine((value) => {
    const url = new URL(value)

    return (
      ['https:', 'http:'].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    )
  })
export const catalogOAuthSchema = upstreamOAuthSetupSchema
  .omit({
    guidance: true,
    clientId: true,
    clientSecret: true,
    metadataEndpoint: true,
    resourceMetadataEndpoint: true,
    authorizationEndpoint: true,
    tokenEndpoint: true,
    registrationEndpoint: true,
    issuer: true,
    resource: true,
  })
  .extend({
    issuer: targetUrl,
    metadataEndpoint: targetUrl.optional(),
    resourceMetadataEndpoint: targetUrl.optional(),
    resource: targetUrl.optional(),
    authorizationEndpoint: targetUrl,
    tokenEndpoint: targetUrl,
    registrationEndpoint: targetUrl.optional(),
  })
  .refine(supportsOAuthSetupValues)
const authentication = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('none') }),
  z.strictObject({ type: z.literal('bearer') }),
  z.strictObject({
    type: z.literal('header-key'),
    headerName: z
      .string()
      .regex(/^[A-Za-z][A-Za-z0-9-]{0,63}$/)
      .refine((name) => !isReservedUpstreamHeader(name)),
  }),
  z.strictObject({ type: z.literal('oauth-code'), setup: catalogOAuthSchema }),
])
export const catalogSetupSchema = z.strictObject({
  id: catalogSlugSchema,
  profile: z.enum(['mcp-http-v1', 'openapi-json-v1']),
  requires: z
    .array(catalogSlugSchema)
    .max(32)
    .refine((values) => new Set(values).size === values.length),
  target: z.union([
    z.strictObject({
      url: targetUrl,
      protocolVersion: z.enum(['2026-07-28', '2025-11-25', '2025-06-18', '2025-03-26']),
    }),
    z.strictObject({
      document: z.record(z.string(), z.unknown()),
      baseUrl: targetUrl,
      securityScheme: z.string().max(128),
      securitySelections: z.record(z.string().max(4096), z.string().max(128)),
    }),
  ]),
  authentication,
  guidance: oauthGuidanceContentsSchema,
})
export const providerDefinitionSchema = z.strictObject({
  schemaVersion: z.literal(1),
  providerId: catalogSlugSchema,
  revision: catalogRevisionSchema,
  name: catalogTextSchema.min(1).max(120),
  summary: catalogTextSchema,
  documentation: z.array(oauthGuidanceLinkSchema).max(10),
  setups: z
    .array(catalogSetupSchema)
    .min(1)
    .max(8)
    .refine((setups) => new Set(setups.map((setup) => setup.id)).size === setups.length),
})
export type ProviderDefinition = z.infer<typeof providerDefinitionSchema>
export const catalogSourceSchema = z.strictObject({
  url: targetUrl,
  catalogId: catalogSlugSchema,
  publicKeys: z.array(z.string().min(1).max(1024)).min(1).max(2),
  enabled: z.boolean(),
  development: z.boolean(),
})
export const catalogSourcePreviewSchema = z.strictObject({
  revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  source: catalogSourceSchema.nullable(),
})
export const catalogSourceWriteSchema = catalogSourcePreviewSchema.extend({
  confirmation: catalogDigestSchema,
})
export const catalogSelectionSchema = z.strictObject({
  origin: z.string().min(1).max(80),
  providerId: catalogSlugSchema,
  revision: catalogRevisionSchema,
  digest: catalogDigestSchema,
})
export const catalogLocalWriteSchema = z.strictObject({
  providerId: z.uuid().optional(),
  revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0),
  document: z.string().max(8 * 1024 * 1024),
})
export const catalogLocalWithdrawSchema = z.strictObject({
  providerId: z.uuid(),
  revision: catalogRevisionSchema,
})
export const catalogCreateSchema = catalogSelectionSchema.extend({
  setupId: catalogSlugSchema,
  name: z.string().trim().min(1).max(100),
  network: z.enum(['public', 'internal']),
  allowPlaintextCredentials: z.boolean(),
  acknowledgeStale: z.boolean(),
  account: catalogTextSchema.min(1),
  resource: catalogTextSchema.min(1),
  secret: z.string().min(1).max(4096).optional(),
  teamControl: teamCredentialControlSchema.optional(),
})
export const catalogCreateWriteSchema = catalogCreateSchema.extend({
  confirmation: catalogDigestSchema,
})
export const bundledOpenapiCreateSchema = catalogCreateSchema
  .pick({ providerId: true, setupId: true, name: true, secret: true, teamControl: true })
  .required({ secret: true })
export const bundledOAuthCreateSchema = bundledOpenapiCreateSchema.pick({
  providerId: true,
  setupId: true,
  name: true,
})
export const catalogForkSchema = catalogSelectionSchema
export const catalogGuidanceSchema = z.union([
  z.strictObject({ id: z.uuid() }),
  catalogSelectionSchema.extend({ setupId: catalogSlugSchema }),
])
export function catalogOAuthPublicSetup(setup: z.infer<typeof catalogSetupSchema>) {
  if (setup.authentication.type !== 'oauth-code') {
    return null
  }

  const {
    authorizationEndpoint,
    tokenEndpoint,
    registrationEndpoint,
    metadataEndpoint,
    resourceMetadataEndpoint,
    ...auth
  } = setup.authentication.setup

  return {
    ...auth,
    ...(resourceMetadataEndpoint
      ? {
          resourceMetadataEndpoint: {
            url: resourceMetadataEndpoint,
            network: 'public' as const,
            allowLoopbackHttp: false,
          },
        }
      : {}),
    ...(metadataEndpoint
      ? {
          metadataEndpoint: {
            url: metadataEndpoint,
            network: 'public' as const,
            allowLoopbackHttp: false,
          },
        }
      : {}),
    authorizationEndpoint: {
      url: authorizationEndpoint,
      network: 'public' as const,
      allowLoopbackHttp: false,
    },
    tokenEndpoint: {
      url: tokenEndpoint,
      network: 'public' as const,
      allowLoopbackHttp: false,
    },
    ...(registrationEndpoint
      ? {
          registrationEndpoint: {
            url: registrationEndpoint,
            network: 'public' as const,
            allowLoopbackHttp: false,
          },
        }
      : {}),
    guidance: { ...setup.guidance, alternativeId: setup.id },
  }
}
export const catalogCreateFormSchema = catalogCreateSchema
  .pick({
    name: true,
    network: true,
    allowPlaintextCredentials: true,
    acknowledgeStale: true,
    account: true,
    resource: true,
  })
  .extend({
    secret: z.string().max(4096),
    ...teamCredentialResourceFormSchema.shape,
  })

export const catalogUpdatePreviewSchema = catalogCreateSchema.omit({ teamControl: true }).extend({
  replaceCredential: z.boolean().default(false),
  id: z.uuid(),
  connectionRevision: catalogRevisionSchema,
})
export const catalogUpdatePrepareSchema = catalogUpdatePreviewSchema.extend({
  oauthSetup: upstreamOAuthSetupSchema.optional(),
  confirmation: catalogDigestSchema,
})
export const catalogUpdateApplySchema = z.strictObject({
  oauthAttemptId: z.uuid().optional(),
  id: z.uuid(),
  connectionRevision: catalogRevisionSchema,
  attemptId: z.uuid(),
  confirmation: catalogDigestSchema,
  acknowledgeStale: z.boolean(),
  confirmUnverifiedAccount: z.literal(true),
})
export const catalogUpdateCancelSchema = z.strictObject({
  id: z.uuid(),
  attemptId: z.uuid(),
})

export const catalogUpdatePrepareReceiptSchema = z.strictObject({
  oauth: upstreamOAuthPublicSetupSchema.optional(),
  attemptId: z.uuid(),
  connectionId: z.uuid(),
  connectionRevision: catalogRevisionSchema,
  confirmation: catalogDigestSchema,
  expiresAt: z.number(),
  state: z.enum(['prepared', 'authorization-pending']),
  authorization: z
    .strictObject({
      attemptId: z.uuid(),
      authorizationUrl: z.url(),
      expiresAt: z.number(),
    })
    .optional(),
  tools: z.array(
    z.strictObject({
      name: z.string(),
      available: z.boolean(),
      reason: z.string().nullable(),
    }),
  ),
  credential: z.string(),
})
export const catalogUpdateApplyReceiptSchema = z.object({
  id: z.uuid(),
  revision: catalogRevisionSchema,
})
export const catalogUpdateFormSchema = catalogCreateFormSchema
  .omit({ teamResource: true })
  .extend({
    candidate: z.string().min(1),
    oauthSetupJson: z.string().max(14000),
  })
  .superRefine((input, context) => {
    if (!input.oauthSetupJson.trim()) {
      return
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(input.oauthSetupJson)
    } catch {
      parsed = null
    }
    if (!upstreamOAuthSetupSchema.safeParse(parsed).success) {
      context.addIssue({
        code: 'custom',
        path: ['oauthSetupJson'],
        message: 'Enter valid OAuth app setup JSON with independently approved endpoints.',
      })
    }
  })
