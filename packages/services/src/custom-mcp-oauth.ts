import {
  CLIENT_CAPABILITIES_META_KEY,
  discoverAuthorizationServerMetadata,
  discoverOAuthProtectedResourceMetadata,
  extractWWWAuthenticateParams,
  type FetchLike,
  PROTOCOL_VERSION_META_KEY,
} from '@modelcontextprotocol/client'
import {
  bundledOAuthBindingSchema,
  type ConnectionSettings,
  upstreamOAuthEndpointSchema,
} from '@patchbay/contracts'
import { isOperationError, OperationError, tryCatch } from '@patchbay/utils'
import {
  mcpOAuthResource,
  oauthFetch,
  supportsAuthorizationCodeWithPkce,
  validateOAuthEndpoints,
} from './upstream-oauth-profile.js'
import {
  assertWorkspaceConnectionNetwork,
  assertWorkspaceOAuthNetwork,
} from './workspace-connection-network.js'

export const customMcpAppId = 'custom-mcp'

function discoveryFailed() {
  return new OperationError(
    'UPSTREAM_OAUTH_INVALID',
    'Could not discover OAuth for this MCP server. Check the HTTPS endpoint and confirm the server publishes protected resource and authorization server metadata.',
  )
}

function bearerChallenge(response: Response) {
  // The SDK reads the first scheme and accepts DPoP. Isolate Bearer and its
  // parameters, preserving any commas inside quoted values.
  const header = response.headers.get('www-authenticate') ?? ''
  let bearer = ''
  let dpop = false

  for (const [part] of header.matchAll(/(?:[^,"]|"(?:[^"\\]|\\.)*")+/g)) {
    const value = part.trim()

    if (/^[^\s=]+\s*=/.test(value)) {
      if (bearer) {
        bearer += `, ${value}`
      }
    } else if (bearer) {
      break
    } else if (/^Bearer(?:\s|$)/i.test(value)) {
      bearer = value
    } else if (/^DPoP(?:\s|$)/i.test(value)) {
      dpop = true
    }
  }

  if (!bearer && dpop) {
    throw new OperationError(
      'UPSTREAM_OAUTH_INVALID',
      'This MCP server requires DPoP. Patchbay supports OAuth with Bearer tokens.',
    )
  }

  response.headers.set('www-authenticate', bearer)

  return extractWWWAuthenticateParams(response)
}

// Request only the opening MCP handshake. No saved credential, tool call or session follows.
async function mcpChallenge(
  { endpoint, protocolVersion }: ConnectionSettings,
  signal: AbortSignal,
  dispatch: Parameters<typeof oauthFetch>[5],
) {
  const target = upstreamOAuthEndpointSchema.parse({ url: new URL(endpoint).href })
  const fetch = oauthFetch(
    target,
    false,
    'challenge',
    signal,
    () => signal.throwIfAborted(),
    dispatch,
  )
  const modern = protocolVersion === '2026-07-28'
  const method = modern ? 'server/discover' : 'initialize'
  const params = modern
    ? {
        _meta: { [PROTOCOL_VERSION_META_KEY]: protocolVersion, [CLIENT_CAPABILITIES_META_KEY]: {} },
      }
    : { protocolVersion, capabilities: {}, clientInfo: { name: 'Patchbay', version: '0.1.0' } }
  const response = await fetch(target.url, {
    method: 'POST',
    headers: {
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
      ...(modern && { 'Mcp-Method': method, 'MCP-Protocol-Version': protocolVersion }),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })

  return bearerChallenge(response)
}

export async function discoverCustomMcpOAuth(
  workspaceId: string,
  settings: ConnectionSettings,
  signal: AbortSignal,
  dispatch: Parameters<typeof oauthFetch>[5],
) {
  assertWorkspaceConnectionNetwork(workspaceId, settings, true)
  const { endpoint, protocolVersion } = settings
  const assertCurrent = () => signal.throwIfAborted()

  // Keep the actual document URLs selected by the SDK, including well-known fallbacks.
  let documentUrl = ''
  const fetchMetadata: FetchLike = async (input, init) => {
    const target = upstreamOAuthEndpointSchema.parse({ url: String(input) })
    const fetch = oauthFetch(target, false, 'metadata', signal, assertCurrent, dispatch)
    const response = await fetch(target.url, init)
    documentUrl = target.url

    return response
  }

  const [error, binding] = await tryCatch(async () => {
    const challenge = await mcpChallenge(settings, signal, dispatch)
    const resource = await discoverOAuthProtectedResourceMetadata(
      endpoint,
      {
        protocolVersion,
        ...(challenge.resourceMetadataUrl && {
          resourceMetadataUrl: challenge.resourceMetadataUrl,
        }),
      },
      fetchMetadata,
    )
    const resourceMetadataEndpoint = { url: documentUrl }
    const issuer = resource.authorization_servers?.[0]

    if (!issuer || resource.resource !== mcpOAuthResource(endpoint)) {
      throw discoveryFailed()
    }

    assertWorkspaceConnectionNetwork(
      workspaceId,
      {
        endpoint: issuer,
        network: 'public',
        allowPlaintextCredentials: false,
      },
      true,
    )
    const issuerOrigin = new URL(issuer).origin
    const metadata = await discoverAuthorizationServerMetadata(issuer, {
      protocolVersion,
      fetchFn: (input, init) => {
        if (new URL(String(input)).origin !== issuerOrigin) {
          throw discoveryFailed()
        }

        return fetchMetadata(input, init)
      },
    })

    if (!metadata || metadata.issuer !== issuer) {
      throw discoveryFailed()
    }

    if (
      !metadata.registration_endpoint ||
      !metadata.token_endpoint_auth_methods_supported?.includes('none')
    ) {
      throw new OperationError(
        'UPSTREAM_OAUTH_INVALID',
        'This server does not advertise dynamic registration for public OAuth clients. Choose another authentication method.',
      )
    }

    if (!supportsAuthorizationCodeWithPkce(metadata)) {
      throw new OperationError(
        'UPSTREAM_OAUTH_INVALID',
        'The authorization server must support authorization codes with S256 PKCE.',
      )
    }

    const discovered = bundledOAuthBindingSchema.parse({
      issuer,
      appId: customMcpAppId,
      resource: endpoint,
      setup: {
        issuer,
        appId: customMcpAppId,
        resource: endpoint,
        resourceMetadataEndpoint,
        metadataEndpoint: { url: documentUrl },
        authorizationEndpoint: { url: metadata.authorization_endpoint },
        tokenEndpoint: { url: metadata.token_endpoint },
        registrationEndpoint: { url: metadata.registration_endpoint },
        registration: 'dynamic',
        clientAuthMethod: 'none',
        pkceS256: true,
        issuerResponseParameterSupported:
          metadata.authorization_response_iss_parameter_supported === true,
        scopes: challenge.scope?.split(' ') ?? resource.scopes_supported ?? [],
      },
    })
    assertWorkspaceOAuthNetwork(workspaceId, discovered.setup)
    await validateOAuthEndpoints(discovered.setup, false, signal)

    return discovered
  })

  if (error) {
    throw isOperationError(error) ? error : discoveryFailed()
  }

  return binding
}
