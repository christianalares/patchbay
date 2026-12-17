import { z } from 'zod'
import { oauthGuidanceResolvedItemSchema, oauthGuidanceSchema } from './oauth-guidance.js'

export const upstreamOAuthSecretValueSchema = z.string().refine((value) => {
  return [...value].every((character) => {
    return character.charCodeAt(0) > 31 && character.charCodeAt(0) !== 127
  })
}, 'OAuth values cannot contain control characters.')
export const upstreamOAuthProtocolValueSchema = upstreamOAuthSecretValueSchema
  .min(1)
  .max(4096)
  .refine((value) => {
    return !value.includes(' ')
  })
const text = upstreamOAuthProtocolValueSchema
export const upstreamOAuthEndpointSchema = z.strictObject({
  url: z.url().max(2048),
  network: z.enum(['public', 'internal']).default('public'),
  allowLoopbackHttp: z.boolean().default(false),
})
export const upstreamOAuthSetupSchema = z.strictObject({
  guidance: oauthGuidanceSchema.optional(),
  appId: text,
  issuer: z.url().max(2048),
  metadataEndpoint: upstreamOAuthEndpointSchema.optional(),
  pkceS256: z.boolean().default(false),
  issuerResponseParameterSupported: z.boolean().default(false),
  resourceMetadataEndpoint: upstreamOAuthEndpointSchema.optional(),
  authorizationEndpoint: upstreamOAuthEndpointSchema,
  tokenEndpoint: upstreamOAuthEndpointSchema,
  registrationEndpoint: upstreamOAuthEndpointSchema.optional(),
  registration: z.enum(['preregistered', 'dynamic']).default('preregistered'),
  clientId: text.optional(),
  clientSecret: text.optional(),
  clientAuthMethod: z.enum(['none', 'client_secret_basic', 'client_secret_post']),
  scopes: z.array(text.max(256)).max(64),
  tokenResponseProfile: z.enum(['slack-user', 'slack-user-rfc']).optional(),
  resource: z.url().max(2048).optional(),
  authorizationParameters: z
    .record(
      z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/),
      upstreamOAuthSecretValueSchema.max(512),
    )
    .default({}),
  ignoredCallbackParameters: z
    .array(z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/))
    .max(8)
    .default([]),
})
export function supportsOAuthSetupValues(
  setup: Pick<
    z.infer<typeof upstreamOAuthSetupSchema>,
    'authorizationParameters' | 'ignoredCallbackParameters' | 'scopes'
  >,
) {
  const reserved =
    /^(response_type|client_id|redirect_uri|scope|state|code_challenge|code_challenge_method|resource|iss|code|error|error_description|error_uri)$/i

  return (
    !Object.keys(setup.authorizationParameters).some((name) => reserved.test(name)) &&
    // A provider may explicitly allow a scope annotation on its callback.
    // Token-response evidence remains authoritative; authorization overrides stay forbidden.
    !setup.ignoredCallbackParameters.some((name) => name !== 'scope' && reserved.test(name)) &&
    new Set(setup.scopes).size === setup.scopes.length &&
    !setup.scopes.some((scope) => /["\\]/.test(scope))
  )
}
export const slackAppRegistrationSchema = z.strictObject({
  clientId: upstreamOAuthProtocolValueSchema,
  revision: z.int().positive(),
})
export const slackAppRegistrationWriteSchema = slackAppRegistrationSchema.extend({
  revision: z.int().nonnegative(),
})

export const upstreamOAuthConfigureSchema = z.strictObject({
  id: z.uuid(),
  revision: z.int().positive(),
  setup: upstreamOAuthSetupSchema,
})
export const upstreamOAuthStartSchema = z.strictObject({
  id: z.uuid(),
  revision: z.int().positive(),
  appRegistrationRevision: z.int().positive().optional(),
})
export const upstreamOAuthConfirmSchema = upstreamOAuthStartSchema
  .omit({ appRegistrationRevision: true })
  .extend({
    attemptId: z.uuid(),
    confirmUnverifiedAccount: z.literal(true),
  })
export const bundledOAuthStartSchema = upstreamOAuthStartSchema
  .omit({ appRegistrationRevision: true })
  .extend({ clientId: text.optional(), clientSecret: text.optional() })
export const bundledOAuthBindingSchema = z.strictObject({
  issuer: z.url().max(2048),
  appId: z.string().min(1).max(128),
  resource: z.string().max(2048),
  setup: upstreamOAuthSetupSchema.omit({ clientId: true, clientSecret: true }),
})
export type BundledOAuthBinding = z.infer<typeof bundledOAuthBindingSchema>
export const bundledOAuthStatusSchema = z.strictObject({
  discovery: upstreamOAuthSetupSchema
    .pick({
      issuer: true,
      resource: true,
      authorizationEndpoint: true,
      registrationEndpoint: true,
      tokenEndpoint: true,
      scopes: true,
    })
    .optional(),
  revision: z.int().positive(),
  connected: z.boolean(),
  hasGrant: z.boolean(),
  needsApp: z.boolean(),
  managedApp: z.enum(['slack', 'google']).nullable(),
  googleDataAccess: z.string().optional(),
  preregistered: z.boolean(),
  clientSecretRequired: z.boolean(),
  callback: z.url(),
  reconnectCallback: z.url(),
  scopes: z.array(z.string()).nullable(),
})
export const upstreamOAuthCancelSchema = z.strictObject({
  id: z.uuid(),
  attemptId: z.uuid(),
})
export const upstreamOAuthCompleteSchema = z.strictObject({
  query: z.string().max(8192),
})
export const upstreamOAuthPreviewSchema = z.strictObject({
  catalogUpdateId: z.uuid().optional(),
  binding: upstreamOAuthSetupSchema.omit({
    clientSecret: true,
    authorizationParameters: true,
    ignoredCallbackParameters: true,
  }),
  attemptId: z.uuid(),
  connectionId: z.uuid(),
  accountVerified: z.literal(false),
  account: z.literal('Unverified account'),
  resource: z.string().nullable(),
  scopes: z.array(z.string()).nullable(),
  requiredScopesMissing: z.boolean(),
  unexpectedScopes: z.boolean().optional(),
  expiresAt: z.number().nullable(),
  refreshTokenAvailable: z.boolean(),
})
export const upstreamOAuthStartReceiptSchema = z.strictObject({
  attemptId: z.uuid(),
  authorizationUrl: z.url(),
  expiresAt: z.number(),
})
export type UpstreamOAuthSetup = z.infer<typeof upstreamOAuthSetupSchema>

export const upstreamOAuthFormSchema = z
  .strictObject({ setupJson: z.string().min(2).max(14_000) })
  .superRefine((value, context) => {
    // Synchronous Zod refinement reports JSON parser failures through its context.
    let setup: unknown
    try {
      setup = JSON.parse(value.setupJson)
    } catch {
      context.addIssue({
        code: 'custom',
        path: ['setupJson'],
        message: 'Enter valid OAuth setup JSON.',
      })

      return
    }
    if (!upstreamOAuthSetupSchema.safeParse(setup).success) {
      context.addIssue({
        code: 'custom',
        path: ['setupJson'],
        message: 'Check the issuer, exact endpoints, app credentials and required scopes.',
      })
    }
  })

export const upstreamOAuthConfirmReceiptSchema = z.strictObject({
  connectionId: z.uuid(),
  revision: z.int().positive(),
  applied: z.literal(true),
})
export const upstreamOAuthCancelReceiptSchema = z.strictObject({
  cancelled: z.literal(true),
})
export const upstreamOAuthDisconnectReceiptSchema = z.strictObject({
  revision: z.int().positive(),
  disconnected: z.literal(true),
  remoteRevocation: z.literal('not-requested'),
})

// An explicit public projection: prompt compilation never accepts credential objects.
export const upstreamOAuthPublicSetupSchema = upstreamOAuthSetupSchema.pick({
  appId: true,
  issuer: true,
  metadataEndpoint: true,
  pkceS256: true,
  issuerResponseParameterSupported: true,
  resourceMetadataEndpoint: true,
  authorizationEndpoint: true,
  tokenEndpoint: true,
  registrationEndpoint: true,
  registration: true,
  clientId: true,
  clientAuthMethod: true,
  scopes: true,
  tokenResponseProfile: true,
  resource: true,
  guidance: true,
})
export type UpstreamOAuthPublicSetup = z.infer<typeof upstreamOAuthPublicSetupSchema>
export function canAutomaticallyConfigureOAuth(
  adapter: string | undefined,
  setup:
    | Pick<
        UpstreamOAuthPublicSetup,
        | 'registration'
        | 'clientAuthMethod'
        | 'metadataEndpoint'
        | 'resourceMetadataEndpoint'
        | 'registrationEndpoint'
      >
    | null
    | undefined,
) {
  return (
    adapter === 'remote-mcp' &&
    setup?.registration === 'dynamic' &&
    setup.clientAuthMethod === 'none' &&
    !!setup.metadataEndpoint &&
    !!setup.resourceMetadataEndpoint &&
    !!setup.registrationEndpoint
  )
}
export const upstreamOAuthGuidanceInputSchema = z.strictObject({
  id: z.uuid(),
  revision: z.int().positive(),
  setup: upstreamOAuthPublicSetupSchema,
})
export const upstreamOAuthGuidanceReceiptSchema = z.strictObject({
  mode: z.enum(['draft-preview', 'saved-setup', 'applied']),
  state: z.enum([
    'registration-needed',
    'registration-available',
    'authorization-needed',
    'authorization-pending',
    'connected',
    'reconnect-required',
    'origin-repair',
  ]),
  provider: z.string(),
  origin: z.string(),
  callback: z.string(),
  registeredCallback: z.string().nullable(),
  clientId: z.string().nullable(),
  scopes: z.array(z.string()),
  alternativeId: z.string(),
  binding: z.strictObject({
    appId: z.string(),
    issuer: z.string(),
    resource: z.string().nullable(),
    authorizationEndpoint: z.string(),
    tokenEndpoint: z.string(),
    registrationEndpoint: z.string().nullable(),
    registration: z.enum(['preregistered', 'dynamic']),
    clientAuthMethod: z.string(),
  }),
  provenance: z.strictObject({
    origin: z.string(),
    providerId: z.string(),
    revision: z.number().int().positive().nullable(),
    digest: z.string().nullable(),
  }),
  prerequisites: z.array(oauthGuidanceResolvedItemSchema),
  steps: z.array(oauthGuidanceResolvedItemSchema),
  referenceSteps: z.array(oauthGuidanceResolvedItemSchema),
  caveats: z.array(z.string()),
  documentation: z.array(z.strictObject({ label: z.string(), url: z.string() })),
  operations: z.array(z.string()),
  prompt: z.string(),
})
export const upstreamOAuthGuidanceStatusSchema = z.strictObject({
  state: z.enum(['missing-app-details', 'configured']),
  applied: upstreamOAuthGuidanceReceiptSchema.nullable(),
  saved: upstreamOAuthGuidanceReceiptSchema.nullable(),
})

export function publicOAuthSetup(setup: UpstreamOAuthSetup): UpstreamOAuthPublicSetup {
  return {
    appId: setup.appId,
    issuer: setup.issuer,
    metadataEndpoint: setup.metadataEndpoint,
    pkceS256: setup.pkceS256,
    issuerResponseParameterSupported: setup.issuerResponseParameterSupported,
    resourceMetadataEndpoint: setup.resourceMetadataEndpoint,
    authorizationEndpoint: setup.authorizationEndpoint,
    tokenEndpoint: setup.tokenEndpoint,
    registrationEndpoint: setup.registrationEndpoint,
    registration: setup.registration,
    clientId: setup.clientId,
    clientAuthMethod: setup.clientAuthMethod,
    scopes: setup.scopes,
    ...(setup.tokenResponseProfile ? { tokenResponseProfile: setup.tokenResponseProfile } : {}),
    resource: setup.resource,
    guidance: setup.guidance,
  }
}

export type UpstreamOAuthGuidance = z.infer<typeof upstreamOAuthGuidanceReceiptSchema>
