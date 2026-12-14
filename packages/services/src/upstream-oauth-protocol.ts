import { registerClient } from '@modelcontextprotocol/client'
import type { UpstreamOAuthSetup } from '@patchbay/contracts'
import { isOperationError, OperationError, tryCatch } from '@patchbay/utils'
import { z } from 'zod'
import {
  clientSchema,
  mcpOAuthResource,
  metadataSchema,
  oauthFetch,
  oauthInput,
  validateOAuthEndpoints,
} from './upstream-oauth-profile.js'

export async function prepareUpstreamOAuth(
  saved: { adapter: string; endpoint: string },
  setup: UpstreamOAuthSetup,
  { origin, callback }: { origin: string; callback: string },
  dev: boolean,
  budget: () => AbortSignal,
  assertCurrent: () => void,
  dispatchRegistration?: Parameters<typeof oauthFetch>[5],
) {
  const signal = budget()
  await validateOAuthEndpoints(setup, dev, signal)
  let metadata: z.infer<typeof metadataSchema>
  if (setup.metadataEndpoint) {
    const response = await oauthFetch(
      setup.metadataEndpoint,
      dev,
      'metadata',
      signal,
      assertCurrent,
    )(setup.metadataEndpoint.url, { method: 'GET' })

    if (!response.ok) {
      throw oauthInput()
    }

    const value: unknown = await response.json()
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
    !metadata.response_types_supported.includes('code') ||
    metadata.grant_types_supported?.includes('authorization_code') === false ||
    !metadata.code_challenge_methods_supported.includes('S256') ||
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

    const response = await oauthFetch(
      setup.resourceMetadataEndpoint,
      dev,
      'metadata',
      budget(),
      assertCurrent,
    )(setup.resourceMetadataEndpoint.url, { method: 'GET' })

    if (!response.ok) {
      throw oauthInput()
    }

    const value: unknown = await response.json()
    const protectedResource = z
      .object({
        resource: z.string(),
        authorization_servers: z.array(z.string()),
      })
      .parse(value)

    if (
      protectedResource.resource !== resource ||
      !protectedResource.authorization_servers.includes(setup.issuer)
    ) {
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
