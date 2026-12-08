import { z } from 'zod'
import { accessModeSchema, memberConnectionGrantTargetSchema } from './connection-grants.js'

const interactionDetails = z.object({
  uid: z.string(),
  nonce: z.string(),
  clientName: z.string(),
  redirectHost: z.string(),
  loopback: z.boolean(),
  resource: z.string(),
  refresh: z.boolean(),
})
const groupInteraction = interactionDetails.extend({
  groupName: z.string().nullable(),
  connections: z.array(z.object({ id: z.string(), name: z.string(), mode: accessModeSchema })),
})
const personalInteraction = interactionDetails.extend({
  githubLogin: z.string().nullable(),
  signInError: z.boolean(),
})
// Cover two full Remote MCP inventories while bounding the stored grant snapshot.
export const clientGrantToolLimit = 4096
export const clientConsentToolChoicesSchema = z
  .record(z.uuid(), z.int().positive())
  .refine(
    (choices) => Object.keys(choices).length <= clientGrantToolLimit,
    'Select up to 4,096 tools.',
  )
export const clientConsentSubmissionSchema = z.strictObject({
  toolChoices: clientConsentToolChoicesSchema,
})
export const clientConsentConnectionsSchema = z.array(
  z.object({
    id: z.uuid(),
    name: z.string(),
    workspaceName: z.string().nullable(),
    bundledProviderId: z.string().nullable().default(null),
    tools: z.array(z.object({ id: z.uuid(), name: z.string(), revision: z.int().positive() })),
  }),
)
export const consumerInteractionSchema = z.discriminatedUnion('stage', [
  groupInteraction.extend({ stage: z.literal('enroll') }),
  groupInteraction.extend({ stage: z.literal('consent') }),
  personalInteraction.extend({ stage: z.literal('sign-in') }),
  personalInteraction.extend({
    stage: z.literal('personal-consent'),
    connections: clientConsentConnectionsSchema,
  }),
  personalInteraction.extend({ stage: z.literal('restart') }),
])
export const consumerInteractionIdSchema = z.string().regex(/^[A-Za-z0-9_-]{16,128}$/)
export const consumerClientLogoSchema = z.object({
  invertInDark: z.boolean().default(false),
  icon: z.string().startsWith('data:image/svg+xml;base64,').nullable(),
})

export function consumerInteractionPath(id: string) {
  return `/oauth/interaction/${consumerInteractionIdSchema.parse(id)}`
}
export const enrollmentRevealSchema = z.strictObject({
  id: z.uuid(),
  currentPassword: z.string().min(1).max(128),
})

export const accessGroupResetSchema = enrollmentRevealSchema.extend({
  revision: z.int().positive(),
  generation: z.int().positive(),
})

export const raycastIosCallback = 'com.raycast.ios://oauth'

export const oauthClientRegistrationSchema = z
  .strictObject({
    client_name: z.string().max(120).optional(),
    logo_uri: z
      .url()
      .max(2048)
      .refine((value) => {
        if (!URL.canParse(value)) {
          return false
        }

        const url = new URL(value)

        return url.protocol === 'https:' && !url.username && !url.password && !url.hash
      })
      .optional(),
    application_type: z.enum(['native', 'web']).optional(),
    redirect_uris: z.array(z.url()).min(1).max(10),
    token_endpoint_auth_method: z
      .enum(['none', 'client_secret_basic', 'client_secret_post'])
      .optional(),
    grant_types: z
      .array(z.enum(['authorization_code', 'refresh_token']))
      .min(1)
      .optional(),
    response_types: z.tuple([z.literal('code')]).optional(),
    scope: z
      .string()
      .refine(
        (value) => value.split(' ').every((scope) => ['mcp', 'offline_access'].includes(scope)),
        'Use mcp and optional offline_access',
      )
      .optional(),
  })
  .overwrite(({ logo_uri: _logoUri, ...metadata }) => {
    if (metadata.redirect_uris.length === 1 && metadata.redirect_uris[0] === raycastIosCallback) {
      return {
        ...metadata,
        application_type: metadata.application_type ?? 'native',
        token_endpoint_auth_method: metadata.token_endpoint_auth_method ?? 'none',
      }
    }

    if (
      metadata.application_type === undefined &&
      metadata.token_endpoint_auth_method === 'none' &&
      metadata.redirect_uris.some((value) => {
        if (!URL.canParse(value)) {
          return false
        }

        const url = new URL(value)

        return (
          url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
        )
      })
    ) {
      return { ...metadata, application_type: 'native' }
    }

    return metadata
  })
  .superRefine((metadata, ctx) => {
    for (const [index, value] of metadata.redirect_uris.entries()) {
      const url = new URL(value)
      const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
      const appCallback =
        value === raycastIosCallback &&
        metadata.redirect_uris.length === 1 &&
        metadata.application_type === 'native' &&
        metadata.token_endpoint_auth_method === 'none'
      if (
        url.username ||
        url.password ||
        url.hash ||
        value.includes('*') ||
        (url.protocol !== 'https:' &&
          !appCallback &&
          !(url.protocol === 'http:' && loopback && metadata.application_type === 'native'))
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['redirect_uris', index],
          message:
            'Use HTTPS, an explicit native HTTP loopback callback, or the exact public Raycast iOS app callback, without credentials, fragments or wildcards.',
        })
      }
    }
  })
export const oauthClientReceiptSchema = z.object({
  client_id: z.string(),
  client_secret: z.string().optional(),
})

export const oauthClientIdSchema = z.strictObject({
  id: z.string().min(1).max(256),
})
export const personalClientRevokeSchema = z.strictObject({
  authorizationId: z.string().regex(/^[A-Za-z0-9_-]{1,256}$/),
})
export const personalClientTargetSchema = personalClientRevokeSchema.extend({
  personalId: z.uuid(),
})
export const clientGrantEditorSchema = z.union([
  personalClientTargetSchema,
  z.strictObject({ personalId: z.uuid(), connectionId: z.uuid() }),
])
export const clientGrantSaveSchema = personalClientTargetSchema.extend({
  connectionId: z.uuid(),
  revision: z.string().regex(/^[a-f0-9]{64}$/),
  memberId: memberConnectionGrantTargetSchema.shape.memberId.optional(),
  changes: z
    .record(
      z.uuid(),
      z.discriminatedUnion('selected', [
        z.strictObject({ selected: z.literal(true), revision: z.int().positive() }),
        z.strictObject({ selected: z.literal(false), revision: z.int().positive().optional() }),
      ]),
    )
    .refine((changes) => Object.keys(changes).length > 0, 'Change at least one tool to save.')
    .refine(
      (changes) => Object.keys(changes).length <= 2 * clientGrantToolLimit,
      'Change up to 8,192 selections at a time.',
    ),
})
export const clientGrantSavePath = '/api/clients/grants'
export const personalClientRenameSchema = personalClientTargetSchema.extend({
  label: z.string().trim().min(1, 'Enter a client name.').max(120),
})
const clientWorkspaceAccessTarget = personalClientTargetSchema.extend({
  enabled: z.boolean(),
})
export const clientWorkspaceAccessSchema = z.discriminatedUnion('kind', [
  clientWorkspaceAccessTarget.extend({
    kind: z.literal('workspace'),
    workspaceId: z.uuid(),
  }),
  clientWorkspaceAccessTarget.extend({ kind: z.literal('automatic') }),
])
export const clientAuthorizationRevokeSchema = personalClientRevokeSchema.extend({
  id: z.uuid(),
})
export const consumerEnrollmentInputSchema = z.strictObject({
  password: z.string().min(1).max(128),
})
export const consumerActionResultSchema = z.object({
  location: z.string().min(1).max(2048),
})
