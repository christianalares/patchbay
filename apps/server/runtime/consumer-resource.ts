import { randomUUID } from 'node:crypto'
import {
  bearerAuthChallengeResponse,
  createMcpHandler,
  McpServer,
  OAuthError,
  OAuthErrorCode,
  ProtocolError,
  readRequestBody,
  specTypeSchemas,
  verifyBearerToken,
} from '@modelcontextprotocol/server'
import {
  botToolDefinitions,
  consumerToolDefinitions,
  personalToolDefinitions,
} from '@patchbay/contracts'
import { botTokenPrefix, type Installation, type PostgresInstallation } from '@patchbay/services'
import { exceedsJsonDepth, isOperationError, tryCatch } from '@patchbay/utils'
import type Provider from 'oidc-provider'
import { createActivityClientAddress } from './activity-client-address.js'
import type { readConfiguration } from './configuration.js'
import { mcpCors, registeredOrigins, validBrowserOrigin } from './consumer-cors.js'
import type { ConsumerProtocolService, ConsumerService } from './consumer-profile.js'
import { consumerAuthMethods as authMethods, consumerScopes as scopes } from './consumer-profile.js'
import type { OwnerAdapter } from './owner-adapter.js'

const consumerInstructions =
  'Patchbay gives this client access to named Connections. The Built-in Patchbay Connection provides Patchbay’s own operations. Start with patchbay.search to discover what this client can use, then use patchbay.describe for a selected tool’s schema and patchbay.call to run it.'

function structuredToolResult(value: Record<string, unknown>) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(value) }],
    structuredContent: value,
  }
}

export function isConsumerIssuerMetadata(path: string) {
  return (
    path === '/.well-known/oauth-authorization-server/oauth' ||
    path === '/.well-known/oauth-authorization-server' ||
    path === '/oauth/.well-known/oauth-authorization-server'
  )
}

export function consumerResourceGroup(service: ConsumerService, origin: string, resource: unknown) {
  if (typeof resource !== 'string' || !resource.startsWith(`${origin}/mcp/`)) {
    return undefined
  }

  const id = resource.slice(`${origin}/mcp/`.length)

  return /^[a-f0-9-]{36}$/.test(id) && resource === `${origin}/mcp/${id}`
    ? service.currentGroup(id)
    : undefined
}

type ResourceProfile =
  | {
      kind: 'access-group' | 'personal'
      service: ConsumerProtocolService
      provider: Provider
      resourceOrigin: string
      assertCanonicalHost: OwnerAdapter['assertCanonicalHost']
      resolveResourcePath(path: string): string | undefined
    }
  | { kind: 'public-bot'; botId: string }
  | { kind: 'private-bot'; assertCanonicalHost: OwnerAdapter['assertCanonicalHost'] }

export function createConsumerResource(
  installation: Pick<Installation, 'tools' | 'bots'> | Pick<PostgresInstallation, 'tools' | 'bots'>,
  config: Pick<
    Awaited<ReturnType<typeof readConfiguration>>,
    'origin' | 'devConsumerOAuth' | 'activityTrustedProxies'
  >,
  profile: ResourceProfile,
) {
  const { tools } = installation
  const oauth = profile.kind === 'personal' || profile.kind === 'access-group' ? profile : undefined
  const workspaceResource = profile.kind !== 'access-group'
  const resourceOrigin = oauth?.resourceOrigin ?? config.origin
  const bots = workspaceResource && resourceOrigin === config.origin ? installation.bots : null
  const issuer = `${config.origin}/oauth`
  const enabled = config.origin.startsWith('https:') || config.devConsumerOAuth
  const peers = new WeakMap<Request, string>()
  const clientAddress = createActivityClientAddress(config.activityTrustedProxies)
  async function allowsBrowserOrigin(origin: string, clientId?: string) {
    if (!validBrowserOrigin(origin)) {
      return false
    }
    if (origin === config.origin) {
      return true
    }

    const registered = oauth && (await registeredOrigins(oauth.service, clientId))

    return registered?.has(origin) ?? false
  }

  const mcp = createMcpHandler(
    ({ authInfo, requestInfo }) => {
      const server = new McpServer(
        { name: 'Patchbay', version: '0.1.0' },
        { capabilities: { tools: { listChanged: false } }, instructions: consumerInstructions },
      )
      const authorizationId = String(authInfo?.extra?.authorizationId ?? '')
      const resource = String(authInfo?.resource ?? '')
      const context =
        authInfo?.extra?.kind === 'bot'
          ? { kind: 'bot' as const, authorizationId, resource }
          : {
              authorizationId,
              clientId: authInfo?.clientId ?? '',
              resource,
              expiresAt: authInfo?.expiresAt ?? 0,
            }
      server.server.setRequestHandler('tools/list', async () => {
        await tools.assertAuthority(context)
        const validated = await specTypeSchemas.ListToolsResult['~standard'].validate({
          tools:
            context.kind === 'bot'
              ? botToolDefinitions
              : profile.kind === 'personal'
                ? personalToolDefinitions
                : consumerToolDefinitions,
          ttlMs: 0,
          cacheScope: 'private',
        })

        if (validated.issues) {
          throw new ProtocolError(-32603, 'Tool definitions are unavailable.')
        }

        return validated.value
      })
      server.server.setRequestHandler('tools/call', async (request, ctx) => {
        if (
          !['patchbay.call', 'patchbay.describe', 'patchbay.search'].includes(request.params.name)
        ) {
          throw new ProtocolError(-32602, 'Unknown tool.', {
            code: 'INPUT_INVALID',
          })
        }

        const [error, result] = await tryCatch(async () => {
          const name = request.params.name
          const args = request.params.arguments ?? {}

          if (name === 'patchbay.call') {
            const called = await tools.call(context, args, ctx.mcpReq.signal, {
              clientIpAddress: requestInfo ? (peers.get(requestInfo) ?? null) : null,
              clientUserAgent: requestInfo?.headers.get('user-agent')?.slice(0, 1024) || null,
            })

            return called.kind === 'upstream' ? called.value : structuredToolResult(called.value)
          }

          const value =
            name === 'patchbay.search'
              ? await tools.search(context, args, ctx.mcpReq.signal)
              : name === 'patchbay.describe'
                ? await tools.describe(context, args, ctx.mcpReq.signal)
                : undefined

          if (value === undefined) {
            throw new ProtocolError(-32601, 'Unknown tool.')
          }

          return structuredToolResult(value)
        })

        if (error) {
          const code = isOperationError(error) ? error.code : 'INTERNAL_ERROR'

          throw new ProtocolError(
            [
              'INPUT_INVALID',
              'TOOL_UNAVAILABLE',
              'TOOL_DEFINITION_CHANGED',
              'SEARCH_CHANGED',
              'SKILL_CATALOG_CHANGED',
              'SKILL_REVISION_CHANGED',
            ].includes(code)
              ? -32602
              : -32603,
            isOperationError(error) ? error.message : 'The tool request could not complete.',
            {
              code,
              ...(code === 'SERVER_BUSY' ? { retryAfterSeconds: 1 } : {}),
              correlationId:
                'correlationId' in error && typeof error.correlationId === 'string'
                  ? error.correlationId
                  : randomUUID(),
              ...('mayHaveExecuted' in error && error.mayHaveExecuted === true
                ? { mayHaveExecuted: true }
                : {}),
            },
          )
        }

        return server.server.projectCallToolResult(result, undefined)
      })

      return server
    },
    { legacy: 'stateless' },
  )

  return async (
    request: Request,
    rawHeaders?: readonly string[],
    remoteAddress?: string,
    rawPath?: string,
  ) => {
    const path = new URL(request.url).pathname

    if (profile.kind === 'public-bot' && path !== '/mcp') {
      return undefined
    }

    const metadata = !!oauth && path.startsWith('/.well-known/oauth-protected-resource/')
    const resourcePath = metadata
      ? path.slice('/.well-known/oauth-protected-resource'.length)
      : path
    const issuerMetadata = !!oauth && isConsumerIssuerMetadata(path)
    const matched = workspaceResource
      ? resourcePath === '/mcp'
      : /^\/mcp\/[a-f0-9-]{36}$/.test(resourcePath)

    if (!matched && !issuerMetadata) {
      return undefined
    }

    if (workspaceResource && rawPath !== path) {
      return Response.json({ error: 'not_found' }, { status: 404 })
    }

    if (profile.kind !== 'public-bot') {
      profile.assertCanonicalHost(
        request.headers,
        rawHeaders,
        issuerMetadata ? config.origin : resourceOrigin,
      )
    }

    if (!enabled) {
      return Response.json(
        {
          error: {
            code: 'CONSUMER_HTTPS_REQUIRED',
            message:
              'Configure HTTPS for consumer OAuth; local development requires --dev-consumer-oauth.',
          },
        },
        { status: 503 },
      )
    }

    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store',
    }

    if (
      request.method !== 'GET' &&
      request.method !== 'HEAD' &&
      (issuerMetadata || path.startsWith('/.well-known/'))
    ) {
      return new Response(null, {
        status: 405,
        headers: { Allow: 'GET, HEAD' },
      })
    }

    if (issuerMetadata) {
      return Response.json(
        {
          issuer,
          authorization_endpoint: `${issuer}/authorize`,
          token_endpoint: `${issuer}/token`,
          registration_endpoint: `${issuer}/register`,
          revocation_endpoint: `${issuer}/revoke`,
          jwks_uri: `${issuer}/jwks`,
          scopes_supported: scopes,
          response_types_supported: ['code'],
          response_modes_supported: ['query'],
          grant_types_supported: ['authorization_code', 'refresh_token'],
          token_endpoint_auth_methods_supported: authMethods,
          revocation_endpoint_auth_methods_supported: authMethods,
          code_challenge_methods_supported: ['S256'],
          authorization_response_iss_parameter_supported: true,
        },
        { headers: cors },
      )
    }

    const resource = oauth ? oauth.resolveResourcePath(resourcePath) : `${resourceOrigin}/mcp`

    if (!resource) {
      return Response.json({ error: 'not_found' }, { status: 404 })
    }

    if (metadata) {
      return Response.json(
        {
          resource,
          authorization_servers: [issuer],
          bearer_methods_supported: ['header'],
          scopes_supported: ['mcp'],
        },
        { headers: cors },
      )
    }

    const origin = request.headers.get('origin')

    if (request.method === 'OPTIONS' && oauth) {
      if (!origin || !(await allowsBrowserOrigin(origin))) {
        return Response.json({ error: 'access_denied' }, { status: 403 })
      }

      const requested =
        request.headers
          .get('access-control-request-headers')
          ?.toLowerCase()
          .split(',')
          .map((name) => name.trim()) ?? []
      const allowed = mcpCors(origin)['Access-Control-Allow-Headers'].toLowerCase().split(', ')

      if (requested.some((name) => !allowed.includes(name))) {
        return Response.json({ error: 'access_denied' }, { status: 403 })
      }

      return new Response(null, { status: 204, headers: mcpCors(origin) })
    }

    const authorizationHeader = request.headers.get('authorization') ?? ''
    const bearerOptions = {
      verifier: {
        async verifyAccessToken(token: string) {
          if (!oauth || token.startsWith(botTokenPrefix)) {
            const saved =
              authorizationHeader.match(/^Bearer (\S+)$/i)?.[1] === token
                ? await bots?.verifyToken(token)
                : undefined

            if (!saved || (profile.kind === 'public-bot' && saved.botId !== profile.botId)) {
              throw new OAuthError(OAuthErrorCode.InvalidToken, 'Supply an active Bot token.')
            }

            return {
              token,
              clientId: saved.botId,
              scopes: ['mcp'],
              // The SDK requires a numeric expiry. The database represents Never as null.
              expiresAt: saved.expiresAt === null ? Infinity : saved.expiresAt / 1000,
              resource: new URL(resource),
              extra: { kind: 'bot', authorizationId: saved.id },
            }
          }

          const value = await oauth.provider.AccessToken.find(token)
          const authorization = value?.grantId && (await oauth.service.binding(value.grantId))

          if (
            !value ||
            !authorization ||
            value.aud !== resource ||
            authorization.resource !== resource ||
            !value.exp ||
            !Number.isFinite(value.exp) ||
            value.exp <= Date.now() / 1000 ||
            value.clientId !== authorization.clientId
          ) {
            throw new OAuthError(
              OAuthErrorCode.InvalidToken,
              'Enroll this client for the selected MCP resource.',
            )
          }

          return {
            token,
            clientId: value.clientId,
            scopes: value.scope?.split(' ') ?? [],
            expiresAt: value.exp,
            resource: new URL(resource),
            extra: { authorizationId: authorization.id },
          }
        },
      },
      requiredScopes: ['mcp'],
      expectedResource: new URL(resource),
      ...(oauth
        ? {
            resourceMetadataUrl: `${resourceOrigin}/.well-known/oauth-protected-resource${resourcePath}`,
          }
        : {}),
    }
    const [authorization] = authorizationHeader.split(',')
    const [verificationError, verified] = await tryCatch(() => {
      return verifyBearerToken(authorization || undefined, bearerOptions)
    })
    const authorityBusy =
      workspaceResource &&
      isOperationError(verificationError) &&
      verificationError.code === 'SERVER_BUSY'
    const authInfo = verificationError
      ? authorityBusy
        ? Response.json(
            { error: 'temporarily_unavailable' },
            {
              status: 503,
              headers: { 'Retry-After': '1' },
            },
          )
        : bearerAuthChallengeResponse(verificationError, bearerOptions)
      : verified

    if (authInfo instanceof Response) {
      if (origin && (await allowsBrowserOrigin(origin))) {
        for (const [name, value] of Object.entries(mcpCors(origin))) {
          authInfo.headers.set(name, value)
        }
        if (authorityBusy) {
          authInfo.headers.append('Access-Control-Expose-Headers', 'Retry-After')
        }
      }

      return authInfo
    }

    if (origin !== null) {
      const allowed =
        authInfo.extra?.kind === 'bot'
          ? origin === config.origin
          : await allowsBrowserOrigin(origin, authInfo.clientId)
      if (!allowed) {
        return Response.json({ error: 'access_denied' }, { status: 403 })
      }
    }

    let parsedBody: unknown
    if (request.method === 'POST') {
      let deadline: ReturnType<typeof setTimeout> | undefined
      const [readError, body] = await tryCatch(() => {
        return Promise.race([
          readRequestBody(request, 262144),
          new Promise<never>((_resolve, reject) => {
            deadline = setTimeout(() => reject(new Error('Body deadline')), 5000)
          }),
        ])
      })
      clearTimeout(deadline)

      if (readError) {
        return Response.json({ error: 'invalid_request' }, { status: 408 })
      }

      if (body.tooLarge) {
        return Response.json({ error: 'request_too_large' }, { status: 413 })
      }

      const [parseError, value] = await tryCatch((): unknown => {
        if (exceedsJsonDepth(body.text, 40)) {
          throw new Error('Request nesting limit')
        }

        return JSON.parse(body.text)
      })

      if (parseError || Array.isArray(value)) {
        return Response.json({ error: 'invalid_request' }, { status: 400 })
      }

      if (
        typeof value === 'object' &&
        value !== null &&
        'method' in value &&
        value.method === 'tools/call' &&
        'params' in value &&
        typeof value.params === 'object' &&
        value.params !== null
      ) {
        const params = value.params
        const unsupported =
          Object.keys(params).some((name) => !['name', 'arguments', '_meta'].includes(name)) ||
          ('_meta' in params &&
            typeof params._meta === 'object' &&
            params._meta !== null &&
            Object.hasOwn(params._meta, 'io.modelcontextprotocol/related-task'))

        if (unsupported) {
          return Response.json({
            jsonrpc: '2.0',
            id:
              'id' in value && (typeof value.id === 'string' || typeof value.id === 'number')
                ? value.id
                : null,
            error: {
              code: -32602,
              message: 'Supply only supported tool parameters.',
              data: { code: 'INPUT_INVALID', correlationId: randomUUID() },
            },
          })
        }
      }
      parsedBody = value
    }
    const ipAddress = clientAddress(remoteAddress, request.headers)
    if (ipAddress) {
      peers.set(request, ipAddress)
    }
    const response = await mcp.fetch(request, {
      authInfo,
      ...(request.method === 'POST' ? { parsedBody } : {}),
    })
    if (origin) {
      for (const [name, value] of Object.entries(mcpCors(origin))) {
        response.headers.set(name, value)
      }
    }

    return response
  }
}
