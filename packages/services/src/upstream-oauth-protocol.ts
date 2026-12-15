import { registerClient } from '@modelcontextprotocol/client'
import type { UpstreamOAuthSetup } from '@patchbay/contracts'
import { isOperationError, OperationError, tryCatch } from '@patchbay/utils'
import { z } from 'zod'
import { customMcpAppId } from './custom-mcp-oauth.js'
import { matchesGoogleWorkspaceResourceIssuer } from './provider-definitions/google-workspace.js'
import {
  clientSchema,
  mcpOAuthResource,
  metadataSchema,
  oauthFetch,
  oauthInput,
  supportsAuthorizationCodeWithPkce,
  validateOAuthEndpoints,
} from './upstream-oauth-profile.js'

export async function prepareUpstreamOAuth(
  saved: { adapter: string; endpoint: string; protocolVersion: string },
  setup: UpstreamOAuthSetup,
  { origin, callback }: { origin: string; callback: string },
  dev: boolean,
  budget: () => AbortSignal,
  assertCurrent: () => void,
  dispatchRegistration?: Parameters<typeof oauthFetch>[5],
) {
  const signal = budget()
  await validateOAuthEndpoints(setup, dev, signal)

  const headers =
    saved.adapter === 'remote-mcp' ? { 'MCP-Protocol-Version': saved.protocolVersion } : {}

  async function readMetadata(endpoint: UpstreamOAuthSetup['tokenEndpoint'], signal: AbortSignal) {
    const fetch = oauthFetch(endpoint, dev, 'metadata', signal, assertCurrent)
    const response = await fetch(endpoint.url, { method: 'GET', headers })

    if (!response.ok) {
      throw oauthInput()
    }

    const value: unknown = await response.json()

    return value
  }

  let metadata: z.infer<typeof metadataSchema>
  if (setup.metadataEndpoint) {
    const value = await readMetadata(setup.metadataEndpoint, signal)
    metadata = metadataSchema.parse(value)
  } else if (saved.adapter === 'openapi' && setup.pkceS256) {
    metadata = {
      issuer: setup.issuer,
      authorization_endpoint: setup.authorizationEndpoint.url,
      token_endpoint: setup.tokenEndpoint.url,
      response_types_supported: ['code'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: [setup.clientAuthMethod],
      authorization_response_iss_parameter_supported: setup.issuerResponseParameterSupported,
    }
  } else {
    throw oauthInput()
  }

  if (
    metadata.issuer !== setup.issuer ||
    metadata.authorization_endpoint !== setup.authorizationEndpoint.url ||
    metadata.token_endpoint !== setup.tokenEndpoint.url ||
    !supportsAuthorizationCodeWithPkce(metadata) ||
    (setup.appId === customMcpAppId &&
      setup.issuerResponseParameterSupported &&
      metadata.authorization_response_iss_parameter_supported !== true) ||
    !metadata.token_endpoint_auth_methods_supported.includes(setup.clientAuthMethod)
  ) {
    throw oauthInput()
  }

  const resource =
    saved.adapter === 'remote-mcp'
      ? mcpOAuthResource(saved.endpoint, setup.resource)
      : setup.resource
  if (saved.adapter === 'remote-mcp') {
    if (!setup.resourceMetadataEndpoint) {
      throw oauthInput()
    }

    const value = await readMetadata(setup.resourceMetadataEndpoint, budget())
    const protectedResource = z
      .object({
        resource: z.string(),
        authorization_servers: z.array(z.string()),
      })
      .parse(value)
    const listedIssuer = protectedResource.authorization_servers.some((issuer) => {
      // Google's resource metadata uses a trailing slash that its OpenID issuer omits.
      return (
        issuer === setup.issuer ||
        matchesGoogleWorkspaceResourceIssuer(saved.endpoint, resource, setup.issuer, issuer)
      )
    })

    if (protectedResource.resource !== resource || !listedIssuer) {
      throw oauthInput()
    }
  }
  let client: z.infer<typeof clientSchema>
  if (setup.registration === 'dynamic') {
    if (
      saved.adapter !== 'remote-mcp' ||
      !setup.registrationEndpoint ||
      metadata.registration_endpoint !== setup.registrationEndpoint.url ||
      setup.clientSecret ||
      setup.clientId
    ) {
      throw oauthInput()
    }

    const fetchFn = oauthFetch(
      setup.registrationEndpoint,
      dev,
      'oauth',
      budget(),
      assertCurrent,
      dispatchRegistration,
    )
    const [error, result] = await tryCatch(() => {
      return registerClient(setup.issuer, {
        metadata,
        clientMetadata: {
          client_name: 'Patchbay upstream Connection',
          redirect_uris: [callback],
          grant_types:
            metadata.grant_types_supported?.includes('refresh_token') === false
              ? ['authorization_code']
              : ['authorization_code', 'refresh_token'],
          response_types: ['code'],
          token_endpoint_auth_method: setup.clientAuthMethod,
        },
        ...(setup.scopes.length > 0 && { scope: setup.scopes.join(' ') }),
        fetchFn,
      })
    })

    if (error && isOperationError(error)) {
      throw error
    }

    if (
      error ||
      result.token_endpoint_auth_method !== setup.clientAuthMethod ||
      result.redirect_uris.length !== 1 ||
      result.redirect_uris[0] !== callback
    ) {
      throw new OperationError(
        'UPSTREAM_OAUTH_INVALID',
        'The provider could not complete dynamic client registration. Check that it accepts this callback URL or choose another authentication method.',
      )
    }

    client = clientSchema.parse({ ...result, issuer: setup.issuer })
  } else {
    if (
      !setup.clientId ||
      (setup.clientAuthMethod !== 'none' && !setup.clientSecret) ||
      (setup.clientAuthMethod === 'none' && setup.clientSecret)
    ) {
      throw oauthInput()
    }

    client = {
      client_id: setup.clientId,
      issuer: setup.issuer,
      ...(setup.clientSecret ? { client_secret: setup.clientSecret } : {}),
    }
  }
  const prepared = {
    setup,
    metadata,
    client,
    callback,
    origin,
    resource,
  }

  return prepared
}
