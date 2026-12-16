import { isIPv4 } from 'node:net'
import type {
  AddClientAuthentication,
  AuthorizationServerMetadata,
} from '@modelcontextprotocol/client'
import {
  type ConnectionSettings,
  supportsOAuthSetupValues,
  type UpstreamOAuthSetup,
  upstreamOAuthProtocolValueSchema,
  upstreamOAuthSecretValueSchema,
  upstreamOAuthSetupSchema,
} from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import { z } from 'zod'
import {
  assertTargetResolvable,
  createTargetFetch,
  targetDenied,
  validateTarget,
} from './upstream-target.js'

export const metadataSchema = z.looseObject({
  issuer: z.string(),
  authorization_endpoint: z.string(),
  token_endpoint: z.string(),
  registration_endpoint: z.string().optional(),
  response_types_supported: z.array(z.string()),
  grant_types_supported: z.array(z.string()).optional(),
  code_challenge_methods_supported: z.array(z.string()),
  token_endpoint_auth_methods_supported: z.array(z.string()),
  authorization_response_iss_parameter_supported: z.boolean().optional(),
})

export function supportsAuthorizationCodeWithPkce(metadata: AuthorizationServerMetadata) {
  return (
    metadata.response_types_supported.includes('code') &&
    metadata.grant_types_supported?.includes('authorization_code') !== false &&
    metadata.code_challenge_methods_supported?.includes('S256') === true
  )
}

export const clientSchema = z.looseObject({
  issuer: z.string(),
  client_id: upstreamOAuthProtocolValueSchema,
  client_secret: upstreamOAuthSecretValueSchema.min(1).max(4096).optional(),
  client_secret_expires_at: z.number().int().nonnegative().max(253402300799).optional(),
})
export const tokenSchema = z.looseObject({
  issuer: z.string(),
  access_token: upstreamOAuthProtocolValueSchema,
  token_type: z.string().regex(/^Bearer$/i),
  refresh_token: upstreamOAuthProtocolValueSchema.optional(),
  expires_in: z
    .number()
    .int()
    .min(0)
    .max(10 * 365 * 86400)
    .optional(),
  scope: z
    .string()
    .max(16384)
    .regex(/^[ -~]*$/)
    .optional(),
})
export const preparedSetupSchema = z.object({
  setup: upstreamOAuthSetupSchema,
  metadata: metadataSchema,
  client: clientSchema,
  callback: z.string(),
  origin: z.string(),
  resource: z.string().optional(),
})
export const grantSchema = z.object({
  prepared: preparedSetupSchema,
  tokens: tokenSchema,
  expiresAt: z.number().nullable(),
  scopeEvidence: z.array(z.string()).nullable(),
  providerIdentity: z
    .object({ resource: z.string().optional(), subject: z.string().optional() })
    .optional(),
})
export function oauthInput() {
  return new OperationError(
    'UPSTREAM_OAUTH_INVALID',
    'Check the exact issuer, approved endpoints, S256 support, scopes and app credentials. Use protected input for secrets.',
  )
}
export function mcpOAuthResource(endpoint: string, declared?: string) {
  const resource = declared ?? endpoint
  const target = new URL(endpoint)
  const audience = new URL(resource)
  const prefix = audience.pathname.endsWith('/') ? audience.pathname : `${audience.pathname}/`

  if (
    audience.origin !== target.origin ||
    audience.username ||
    audience.password ||
    audience.search ||
    audience.hash ||
    (resource !== audience.href && resource !== audience.origin) ||
    (target.pathname !== audience.pathname && !target.pathname.startsWith(prefix))
  ) {
    throw oauthInput()
  }

  return resource
}
export function endpointSettings(
  endpoint: UpstreamOAuthSetup['tokenEndpoint'],
  dev: boolean,
): ConnectionSettings {
  const url = new URL(endpoint.url)

  if (url.href !== endpoint.url) {
    throw targetDenied()
  }

  if (
    url.protocol !== 'https:' &&
    !(
      dev &&
      endpoint.allowLoopbackHttp &&
      endpoint.network === 'internal' &&
      url.protocol === 'http:' &&
      ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname)
    )
  ) {
    throw targetDenied()
  }

  const settings: ConnectionSettings = {
    adapter: 'remote-mcp',
    name: 'OAuth',
    providerName: 'OAuth',
    endpoint: endpoint.url,
    network: endpoint.network,
    allowPlaintextCredentials: endpoint.allowLoopbackHttp,
    protocolVersion: '2026-07-28',
    credential: { type: 'none' },
    securityScheme: '',
    securitySelections: {},
  }
  validateTarget(settings, true)

  return settings
}
export function oauthFetch(
  endpoint: UpstreamOAuthSetup['tokenEndpoint'],
  dev: boolean,
  profile: 'oauth' | 'metadata' | 'challenge',
  signal: AbortSignal,
  assertCurrent: () => void,
  handoff?: Parameters<typeof createTargetFetch>[3],
) {
  const settings = endpointSettings(endpoint, dev)

  return createTargetFetch(settings, signal, assertCurrent, handoff, {
    url: new URL(endpoint.url),
    responseProfile: profile,
  })
}
export async function validateOAuthEndpoints(
  setup: UpstreamOAuthSetup,
  dev: boolean,
  signal: AbortSignal,
) {
  const issuer = new URL(setup.issuer)

  if (
    ![
      'https:',
      ...(dev && ['127.0.0.1', 'localhost', '[::1]'].includes(issuer.hostname) ? ['http:'] : []),
    ].includes(issuer.protocol) ||
    issuer.href.replace(/\/$/, '') !== setup.issuer.replace(/\/$/, '') ||
    issuer.search ||
    issuer.hash ||
    issuer.username ||
    issuer.password
  ) {
    throw oauthInput()
  }

  for (const endpoint of [
    setup.authorizationEndpoint,
    setup.tokenEndpoint,
    setup.metadataEndpoint,
    setup.resourceMetadataEndpoint,
    setup.registrationEndpoint,
  ]) {
    if (endpoint) {
      await assertTargetResolvable(endpointSettings(endpoint, dev), signal)
    }
  }

  if (!supportsOAuthSetupValues(setup)) {
    throw oauthInput()
  }
}
export function exactClientAuthentication(
  prepared: z.infer<typeof preparedSetupSchema>,
  clientSecret = prepared.client.client_secret,
): AddClientAuthentication {
  return (headers, params, tokenUrl) => {
    const { setup, client, metadata } = prepared

    if (
      String(tokenUrl) !== setup.tokenEndpoint.url ||
      metadata.issuer !== setup.issuer ||
      client.issuer !== setup.issuer ||
      !metadata.token_endpoint_auth_methods_supported.includes(setup.clientAuthMethod) ||
      (client.client_secret_expires_at && client.client_secret_expires_at * 1000 <= Date.now())
    ) {
      throw oauthInput()
    }

    if (setup.clientAuthMethod === 'none') {
      params.set('client_id', client.client_id)

      return
    }

    if (!clientSecret) {
      throw oauthInput()
    }

    if (setup.clientAuthMethod === 'client_secret_post') {
      params.set('client_id', client.client_id)
      params.set('client_secret', clientSecret)

      return
    }

    const encode = (value: string) => {
      return new URLSearchParams({ value }).toString().slice(6)
    }
    headers.set(
      'Authorization',
      `Basic ${Buffer.from(`${encode(client.client_id)}:${encode(clientSecret)}`).toString('base64')}`,
    )
  }
}
export function checkedGrant(prepared: z.infer<typeof preparedSetupSchema>, tokens: unknown) {
  const checked = tokenSchema.parse(tokens)

  if (checked.issuer !== prepared.setup.issuer) {
    throw oauthInput()
  }

  return {
    prepared,
    tokens: checked,
    expiresAt: checked.expires_in === undefined ? null : Date.now() + checked.expires_in * 1000,
    scopeEvidence: checked.scope === undefined ? null : checked.scope.split(' ').filter(Boolean),
  }
}

export function assertUpstreamOAuthOrigin(origin: string) {
  const url = new URL(origin)

  if (
    url.protocol !== 'https:' &&
    !(
      url.protocol === 'http:' &&
      (['localhost', '[::1]'].includes(url.hostname) ||
        (isIPv4(url.hostname) && url.hostname.startsWith('127.')))
    )
  ) {
    throw new OperationError(
      'UPSTREAM_OAUTH_HTTPS_REQUIRED',
      'Upstream OAuth requires HTTPS or an HTTP callback on localhost or a literal loopback address.',
    )
  }
}
