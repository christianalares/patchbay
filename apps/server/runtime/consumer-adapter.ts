import type { IncomingMessage, ServerResponse } from 'node:http'
import { oauthClientRegistrationSchema } from '@patchbay/contracts'
import type {
  CollaborativeAuthentication,
  Installation,
  PostgresInstallation,
} from '@patchbay/services'
import { catalogClientLogo, clientLogoNames } from '@patchbay/services'
import { isOperationError, tryCatch } from '@patchbay/utils'
import { errors } from 'oidc-provider'
import { z } from 'zod'
import type { readConfiguration } from './configuration.js'
import { consumerBody } from './consumer-body.js'
import { validBrowserOrigin } from './consumer-cors.js'
import { consumerInteractions } from './consumer-interactions.js'
import {
  type ConsumerProtocolProfile,
  type ConsumerService,
  consumerContentSecurityPolicy,
  consumerScopes as scopes,
  type UserClients,
} from './consumer-profile.js'
import { createConsumerProvider } from './consumer-provider.js'
import {
  consumerResourceGroup,
  createConsumerResource,
  isConsumerIssuerMetadata,
} from './consumer-resource.js'
import type { createOwnerAdapter } from './owner-adapter.js'
import { ownerFailure, ownerFailureStatus } from './owner-failure.js'
import {
  isPersonalConsentApproval,
  personalConsumerInteractions,
} from './personal-consumer-interactions.js'

const object = z.record(z.string(), z.unknown())
// A 4,096-tool selection fits with UUID keys and decimal observation revisions.
const personalConsentBodyLimit = 256 * 1024

export async function createConsumerAdapter(
  installation: Pick<Installation, 'tools' | 'bots'> | Pick<PostgresInstallation, 'tools' | 'bots'>,
  config: Awaited<ReturnType<typeof readConfiguration>>,
  ownerAuth: Pick<
    ReturnType<typeof createOwnerAdapter>,
    'assertRequestHost' | 'assertCanonicalHost' | 'authorizeManagement'
  >,
  protocol:
    | { kind: 'group'; service: ConsumerService; cookieSuffix: string }
    | {
        kind: 'personal'
        service: UserClients
        cookieSuffix: string
        identity: Pick<CollaborativeAuthentication, 'clientSession' | 'startConsumerSignIn'> | null
      },
) {
  const personal = protocol?.kind === 'personal' ? protocol : undefined
  const service = protocol.service
  const issuer = `${config.origin}/oauth`
  const resourceOrigin = personal ? (config.humanMcp?.origin ?? config.origin) : config.origin
  const humanResource = `${resourceOrigin}/mcp`
  const browserHostname = new URL(config.origin).hostname.replace(/\.$/, '')
  if (personal) {
    personal.service.configure(issuer, humanResource)
  } else if (protocol.kind === 'group') {
    protocol.service.configure(issuer)
  }
  const development = config.devConsumerOAuth && new URL(config.origin).protocol === 'http:'
  const enabled = config.origin.startsWith('https:') || config.devConsumerOAuth
  const peers = new WeakMap<IncomingMessage, string>()
  const bodies = new WeakMap<IncomingMessage, unknown>()
  function saveBody(request: IncomingMessage, koaRequest: object, body: unknown) {
    bodies.set(request, body)
    for (const target of [request, koaRequest]) {
      Object.defineProperty(target, 'body', {
        value: body,
        configurable: true,
      })
    }
  }
  const profile: ConsumerProtocolProfile =
    protocol.kind === 'personal'
      ? {
          kind: 'personal',
          acceptsResource: (resource) => resource === humanResource,
          accountAvailable: protocol.service.availableAccount,
        }
      : {
          kind: 'group',
          acceptsResource: (resource) =>
            !!consumerResourceGroup(protocol.service, config.origin, resource),
          accountAvailable: (id) => !!protocol.service.groupForAccount(id),
          groupAccountForResource(resource) {
            const group = consumerResourceGroup(protocol.service, config.origin, resource)

            return group && protocol.service.account(group.id, group.generation)
          },
        }
  const provider = await createConsumerProvider(service, config, profile, protocol.cookieSuffix)
  // Installed in this order: bounded read, mutation queue, validated profile, provider router.
  provider.use(async (ctx, next) => {
    ctx.set('Cache-Control', 'no-store')
    // A no-referrer navigation form serializes Origin as null in Chromium.
    // Only the library's same-origin resume document needs this bounded exception.
    ctx.set(
      'Referrer-Policy',
      /^\/authorize\/[^/]+$/.test(ctx.path) ? 'same-origin' : 'no-referrer',
    )
    ctx.set('Content-Security-Policy', consumerContentSecurityPolicy)
    const [error] = await tryCatch(async () => {
      if (['/token', '/register', '/revoke'].includes(ctx.path) && ctx.get('origin')) {
        if (!validBrowserOrigin(ctx.get('origin'))) {
          ctx.status = 403
          ctx.body = { error: 'access_denied' }

          return
        }

        if (ctx.path === '/register' && ctx.method === 'POST') {
          ctx.set('Access-Control-Allow-Origin', ctx.get('origin'))
          ctx.vary('Origin')
        }

        if (ctx.method === 'OPTIONS') {
          const requested = ctx
            .get('access-control-request-headers')
            .toLowerCase()
            .split(',')
            .map((name) => name.trim())
            .filter(Boolean)

          if (
            ctx.get('access-control-request-method') !== 'POST' ||
            requested.some((name) => !['authorization', 'content-type'].includes(name))
          ) {
            ctx.status = 403
            ctx.body = { error: 'access_denied' }

            return
          }

          ctx.set('Access-Control-Allow-Origin', ctx.get('origin'))
          ctx.set('Vary', 'Origin')
          ctx.set('Access-Control-Allow-Methods', 'POST, OPTIONS')
          ctx.set('Access-Control-Allow-Headers', 'Authorization, Content-Type')
          ctx.status = 204

          return
        }
      }
      if (ctx.method === 'POST') {
        const approvalLimit =
          personal && isPersonalConsentApproval(ctx.path) ? personalConsentBodyLimit : undefined
        const body = await consumerBody(ctx.req, approvalLimit)
        saveBody(ctx.req, ctx.request, body)
      }
      await next()
    })
    if (error) {
      const code = isOperationError(error) ? error.code : 'invalid_request'
      ctx.status =
        code === 'CONSUMER_BODY_TOO_LARGE'
          ? 413
          : code === 'CONSUMER_BODY_TIMEOUT'
            ? 408
            : code === 'CONSUMER_RATE_LIMITED'
              ? 429
              : error instanceof errors.OIDCProviderError
                ? error.status
                : isOperationError(error) &&
                    code !== 'CONSUMER_BODY_INVALID' &&
                    code !== 'INVALID_ENROLLMENT'
                  ? 503
                  : error instanceof SyntaxError ||
                      error instanceof z.ZodError ||
                      isOperationError(error)
                    ? 400
                    : 503
      if ([408, 413].includes(ctx.status)) {
        ctx.set('Connection', 'close')
        ctx.res.once('finish', () => ctx.req.destroy())
      }
      if (code === 'CONSUMER_BUSY') {
        ctx.set('Retry-After', '1')
      }
      if (ctx.status === 429) {
        ctx.set('Retry-After', '3600')
      }
      ctx.body = {
        error:
          ctx.status === 429 || code === 'CONSUMER_BUSY'
            ? 'temporarily_unavailable'
            : error instanceof errors.OIDCProviderError
              ? error.error
              : ctx.status === 503
                ? 'server_error'
                : 'invalid_request',
        error_description: 'The request cannot be completed. Check its format or retry later.',
      }
    }
  })
  provider.use(async (ctx, next) => {
    await service.coordinator.run(next)
    const registration: Record<string, unknown> | null | undefined = ctx.state.logoRegistration
    if (registration !== undefined) {
      // The interaction is validated under the coordinator. The icon lookup can do network I/O.
      ctx.body = { icon: await catalogClientLogo(clientLogoNames(registration ?? undefined)) }
    }
  })
  if (personal?.identity) {
    provider.use(
      personalConsumerInteractions(
        provider,
        personal.service,
        personal.identity,
        config.origin,
        humanResource,
        (request) => bodies.get(request),
      ),
    )
  } else if (protocol.kind === 'group') {
    provider.use(
      consumerInteractions(
        provider,
        protocol.service,
        config.origin,
        protocol.cookieSuffix ?? '',
        development,
        (request) => bodies.get(request),
        (request) => peers.get(request) ?? 'unknown',
      ),
    )
  }
  provider.use(async (ctx, next) => {
    const peer = peers.get(ctx.req) ?? 'unknown'

    if (
      (ctx.path === '/authorize' || /^\/authorize\/[^/]+$/.test(ctx.path)) &&
      ctx.method !== 'GET'
    ) {
      ctx.status = 405
      ctx.set('Allow', 'GET')
      ctx.body = { error: 'invalid_request' }

      return
    }

    if (ctx.method === 'GET' && ctx.path === '/authorize') {
      await service.reserve('authorize', peer)
      const params = new URLSearchParams(ctx.querystring)
      const scope = params.get('scope')?.split(' ') ?? []

      if (
        params.getAll('resource').length !== 1 ||
        !profile.acceptsResource(params.get('resource')) ||
        !scope.includes('mcp') ||
        scope.some((item) => !scopes.includes(item)) ||
        params.get('response_type') !== 'code' ||
        params.get('code_challenge_method') !== 'S256' ||
        (params.has('response_mode') && params.get('response_mode') !== 'query') ||
        params.has('request') ||
        params.has('request_uri') ||
        params.has('claims')
      ) {
        ctx.status = 400
        ctx.body = {
          error: 'invalid_request',
          error_description: 'Use one exact MCP resource, code, mcp scope, and S256 PKCE.',
        }

        return
      }
    }
    if (ctx.method === 'POST' && ['/token', '/revoke', '/register'].includes(ctx.path)) {
      await service.reserve(
        ctx.path === '/register' ? 'register' : ctx.path === '/token' ? 'token' : 'revoke',
        peer,
      )
      const body = object.parse(bodies.get(ctx.req))
      // An omitted token resource is inferred by the library from the
      // validated code/refresh token, never from a default Access Group.
      if (
        ctx.path === '/token' &&
        ((body.resource !== undefined &&
          (typeof body.resource !== 'string' || !profile.acceptsResource(body.resource))) ||
          (body.scope !== undefined &&
            (typeof body.scope !== 'string' ||
              body.scope.split(' ').some((item) => !scopes.includes(item)))))
      ) {
        ctx.status = 400
        ctx.body = {
          error: 'invalid_target',
          error_description: personal
            ? 'Supply exactly the original MCP resource.'
            : 'Supply exactly one original group MCP resource.',
        }

        return
      }

      if (ctx.path === '/register') {
        const metadata = validateRegistration(body)

        if (
          personal &&
          metadata.redirect_uris.some((uri) => {
            const callback = new URL(uri)

            return (
              ['http:', 'https:'].includes(callback.protocol) &&
              callback.hostname.replace(/\.$/, '') === browserHostname
            )
          })
        ) {
          // A host-only browser cookie is sent across ports on the same hostname.
          ctx.status = 400
          ctx.body = {
            error: 'invalid_client_metadata',
            error_description:
              'Use a callback hostname different from the Patchbay dashboard hostname.',
          }

          return
        }

        saveBody(ctx.req, ctx.request, metadata)
      }
    }

    if (
      ctx.path === '/session/end/confirm' &&
      ctx.method === 'POST' &&
      (ctx.get('origin') !== config.origin || ctx.get('sec-fetch-site') === 'cross-site')
    ) {
      ctx.status = 403
      ctx.body = { error: 'access_denied' }

      return
    }

    if (ctx.path.startsWith('/interaction/')) {
      ctx.status = 404

      return
    }

    if (
      !['/authorize', '/token', '/register', '/revoke', '/jwks', '/session/end/confirm'].includes(
        ctx.path,
      ) &&
      !/^\/authorize\/[^/]+$/.test(ctx.path)
    ) {
      ctx.status = 404

      return
    }

    await next()
  })
  const callback = provider.callback()

  return {
    async node(request: IncomingMessage, response: ServerResponse) {
      const path = request.url?.split('?')[0] ?? ''
      const preregistration =
        !personal && path === '/api/management/v1/oauth-clients' && request.method === 'POST'

      if (isConsumerIssuerMetadata(path) || (!path.startsWith('/oauth/') && !preregistration)) {
        return false
      }

      const headers = new Headers()
      for (const [name, value] of Object.entries(request.headers)) {
        if (typeof value === 'string') {
          headers.set(name, value)
        }
      }
      const [error] = await tryCatch(async () => {
        if (preregistration) {
          ownerAuth.assertRequestHost(headers, request.rawHeaders)
        } else {
          ownerAuth.assertCanonicalHost(headers, request.rawHeaders)
        }

        if (personal && !personal.identity) {
          response
            .writeHead(503, { 'Cache-Control': 'no-store', 'Content-Type': 'application/json' })
            .end(JSON.stringify({ error: 'temporarily_unavailable' }))

          return
        }

        if (!enabled) {
          response.writeHead(503, { 'Content-Type': 'application/json' }).end(
            JSON.stringify({
              error: {
                code: 'CONSUMER_HTTPS_REQUIRED',
                message:
                  'Configure an HTTPS origin for consumer OAuth, or use the loopback-only --dev-consumer-oauth flag for local development.',
              },
            }),
          )

          return
        }

        if (preregistration) {
          await ownerAuth.authorizeManagement(headers, true)
          delete request.headers.authorization
          delete request.headers.cookie
          delete request.headers.origin
          request.headers.host = new URL(config.origin).host
        }
        peers.set(request, request.socket.remoteAddress ?? 'unknown')
        for (const name of Object.keys(request.headers)) {
          if (name === 'forwarded' || name.startsWith('x-forwarded-')) {
            delete request.headers[name]
          }
        }
        request.headers['x-forwarded-proto'] = new URL(config.origin).protocol.slice(0, -1)
        if (path === '/oauth/authorize' && request.method === 'GET') {
          const authorization = new URL(request.url ?? path, config.origin)
          if (authorization.searchParams.has('nonce')) {
            // An OIDC nonce has no meaning without an ID token. Normalize it
            // before the library infers its mount from originalUrl and url.
            authorization.searchParams.delete('nonce')
          }
          if (
            authorization.searchParams.get('scope')?.split(' ').includes('offline_access') &&
            !authorization.searchParams.has('prompt')
          ) {
            // Retain the requested offline scope through the library's consent
            // check. Explicit prompts, including none, keep their semantics.
            authorization.searchParams.set('prompt', 'consent')
          }
          request.url = authorization.pathname + authorization.search
        }
        Object.defineProperty(request, 'originalUrl', {
          value: request.url,
          configurable: true,
        })
        request.url = preregistration ? '/register' : request.url?.slice('/oauth'.length)
        callback(request, response)
      })
      if (error && !response.headersSent) {
        const failure = ownerFailure(error)
        response
          .writeHead(ownerFailureStatus(failure.code), {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
          })
          .end(
            JSON.stringify(
              preregistration
                ? { error: { code: failure.code, message: failure.message } }
                : { error: 'access_denied' },
            ),
          )
      }

      return true
    },
    fetch: createConsumerResource(installation, config, {
      kind: profile.kind === 'personal' ? 'personal' : 'access-group',
      service,
      provider,
      resourceOrigin,
      assertCanonicalHost: ownerAuth.assertCanonicalHost,
      resolveResourcePath(path) {
        const resource = resourceOrigin + path

        return profile.acceptsResource(resource) ? resource : undefined
      },
    }),
  }
}

function validateRegistration(body: Record<string, unknown>) {
  const metadata = oauthClientRegistrationSchema.safeParse(body)

  if (!metadata.success) {
    throw new errors.InvalidClientMetadata('Use the supported client registration profile')
  }

  return metadata.data
}
