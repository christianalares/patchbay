import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { Page } from '@playwright/test'
import type { createInstallation } from './installation.js'
import { expect } from './installation.js'
import { upstreamFixture } from './upstream.js'
import { visitWorkspaceAppSetup } from './workspace-navigation.js'

export async function upstreamOAuthFixture(sameOriginResource = false, publicOrigin?: string) {
  const resource = await upstreamFixture()
  const resourceEndpoint = resource.endpoint
  const codes = new Map<string, URLSearchParams>()
  const callbacks: URL[] = []
  const refreshTokens = new Map<string, string>()
  const accessTokens = new Map<string, string>()
  const traffic: {
    path: string
    url: string
    rawBody: string
    body: URLSearchParams
    authorization: string
    cookie: string
  }[] = []
  const controls = {
    tokenMode: 'normal',
    registrationMode: 'normal',
    metadataMode: 'normal',
    metadataProtocol: '',
    supportsRefresh: true,
    challenge: '',
    expiresIn: 3600,
    scope: 'read',
    iss: true,
    omitRefresh: false,
    omitInitialRefresh: false,
    account: '',
    uniqueTokens: false,
    authorizationError: '',
    omitExpiry: false,
    omitScope: false,
    holdToken: false,
    largeRotation: false,
    resource: '',
    resourceIssuer: '',
    issuer: '',
    tokenShape: 'standard',
    authorizationPath: '/authorize',
    tokenEndpoint: '',
    registrationEndpoint: '',

    slackUserId: '',
    slackTeamId: '',
  }
  const held: (() => void)[] = []
  let origin = ''
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', origin)
    const chunks: Buffer[] = []
    for await (const chunk of request) {
      chunks.push(Buffer.from(chunk))
    }
    const body = new URLSearchParams(Buffer.concat(chunks).toString())
    traffic.push({
      path: url.pathname,
      url: url.href,
      rawBody: Buffer.concat(chunks).toString(),
      body,
      authorization: request.headers.authorization ?? '',
      cookie: request.headers.cookie ?? '',
    })
    response.setHeader('Content-Type', 'application/json')
    if (
      controls.metadataProtocol &&
      ['/metadata', '/resource-metadata', '/root-resource', '/challenged-resource'].includes(
        url.pathname,
      ) &&
      request.headers['mcp-protocol-version'] !== controls.metadataProtocol
    ) {
      response.writeHead(400)
      response.end('Incorrect protocol revision')

      return
    }

    if (sameOriginResource && url.pathname === '/mcp') {
      if (controls.challenge && !request.headers.authorization) {
        response.writeHead(401, { 'WWW-Authenticate': controls.challenge })
        response.end('Authentication required')

        return
      }
      const upstream = await fetch(resourceEndpoint, {
        method: request.method ?? 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          ...(request.headers.authorization
            ? { Authorization: request.headers.authorization }
            : {}),
          ...(request.headers['mcp-session-id']
            ? { 'Mcp-Session-Id': String(request.headers['mcp-session-id']) }
            : {}),
        },
        ...(!['GET', 'HEAD'].includes(request.method ?? 'POST')
          ? { body: Buffer.concat(chunks) }
          : {}),
      })
      response.writeHead(upstream.status, Object.fromEntries(upstream.headers))
      const body = await upstream.arrayBuffer()
      response.end(Buffer.from(body))
    } else if (url.pathname === '/metadata') {
      if (controls.metadataMode === 'redirect') {
        response.writeHead(302, {
          Location: `${origin}/forbidden-metadata-target`,
        })
        response.end()

        return
      }

      response.end(
        JSON.stringify({
          issuer:
            controls.metadataMode === 'issuer' ? `${origin}/foreign` : controls.issuer || origin,
          authorization_endpoint: `${origin}${controls.authorizationPath}`,
          token_endpoint: controls.tokenEndpoint || `${origin}/token`,
          ...(controls.registrationMode === 'unsupported'
            ? {}
            : { registration_endpoint: controls.registrationEndpoint || `${origin}/register` }),
          response_types_supported: ['code'],
          grant_types_supported: controls.supportsRefresh
            ? ['authorization_code', 'refresh_token']
            : ['authorization_code'],
          code_challenge_methods_supported: ['S256'],
          token_endpoint_auth_methods_supported: [
            'none',
            'client_secret_basic',
            'client_secret_post',
          ],
          authorization_response_iss_parameter_supported: controls.iss,
        }),
      )
    } else if (url.pathname === '/resource-metadata' && controls.metadataMode === 'root') {
      response.writeHead(404, { 'Content-Type': 'text/html' })
      response.end('<h1>Not found</h1>')
    } else if (
      ['/resource-metadata', '/root-resource', '/challenged-resource'].includes(url.pathname)
    ) {
      response.end(
        JSON.stringify({
          resource: controls.resource || resource.endpoint,
          authorization_servers: [controls.resourceIssuer || origin],
          scopes_supported: controls.omitScope ? undefined : ['read'],
        }),
      )
    } else if (url.pathname === controls.authorizationPath) {
      if (controls.account) {
        url.searchParams.set('account', controls.account)
      }
      const code = randomUUID()
      codes.set(code, url.searchParams)
      const redirect = new URL(url.searchParams.get('redirect_uri') ?? '')
      if (controls.authorizationError) {
        redirect.searchParams.set('error', controls.authorizationError)
        redirect.searchParams.set('error_description', 'admin-denial-content-canary')
      } else {
        redirect.searchParams.set('code', code)
      }
      redirect.searchParams.set('state', url.searchParams.get('state') ?? '')
      if (controls.iss) {
        redirect.searchParams.set('iss', origin)
      }
      callbacks.push(redirect)
      response.writeHead(302, { Location: redirect.href })
      response.end()
    } else if (url.pathname === '/token') {
      if (controls.tokenMode === 'redirect') {
        response.writeHead(307, {
          Location: `${origin}/forbidden-token-target`,
        })
        response.end()

        return
      }

      if (controls.tokenMode === 'oversize') {
        response.end(
          JSON.stringify({
            access_token: 'oversize-secret-canary',
            token_type: 'Bearer',
            padding: 'x'.repeat(66_000),
          }),
        )

        return
      }

      if (['invalid', 'invalid_client'].includes(controls.tokenMode)) {
        response.writeHead(400)
        response.end(
          JSON.stringify({
            error: controls.tokenMode === 'invalid_client' ? 'invalid_client' : 'invalid_grant',
            error_description: 'provider-error-secret-canary',
          }),
        )

        return
      }

      let account = ''
      if (body.get('grant_type') === 'authorization_code') {
        const code = body.get('code') ?? ''
        const authorization = codes.get(code)
        codes.delete(code)
        const challenge = createHash('sha256')
          .update(body.get('code_verifier') ?? '')
          .digest('base64url')

        if (
          !authorization ||
          authorization.get('code_challenge') !== challenge ||
          authorization.get('redirect_uri') !== body.get('redirect_uri') ||
          authorization.get('resource') !== body.get('resource')
        ) {
          response.writeHead(400)
          response.end('{"error":"invalid_grant"}')

          return
        }

        account = authorization.get('account') ?? 'private'
      } else {
        const old = body.get('refresh_token') ?? ''
        account = refreshTokens.get(old) ?? ''
        if (!controls.omitRefresh) {
          refreshTokens.delete(old)
        }

        if (!account) {
          response.writeHead(400)
          response.end('{"error":"invalid_grant"}')

          return
        }
      }
      const refresh = `refresh-${account}-${randomUUID()}${controls.largeRotation && body.get('grant_type') === 'refresh_token' ? 'x'.repeat(3400) : ''}`
      refreshTokens.set(refresh, account)
      if (controls.holdToken) {
        await new Promise<void>((resolve) => {
          held.push(resolve)
        })
      }

      if (controls.tokenMode === 'lost') {
        request.socket.destroy()

        return
      }

      const access = `access-${account}-${body.get('grant_type') === 'refresh_token' ? 'rotated-' : ''}secret-canary${controls.uniqueTokens ? `-${randomUUID()}` : ''}${controls.largeRotation && body.get('grant_type') === 'refresh_token' ? 'x'.repeat(3400) : ''}`
      accessTokens.set(access, account)
      const tokens = {
        access_token: access,
        token_type: 'Bearer',
        ...(controls.omitScope ? {} : { scope: controls.scope }),
        ...(controls.omitExpiry ? {} : { expires_in: controls.expiresIn }),
        ...((
          body.get('grant_type') === 'authorization_code'
            ? !controls.omitInitialRefresh
            : !controls.omitRefresh
        )
          ? { refresh_token: refresh }
          : {}),
      }
      response.end(
        JSON.stringify(
          controls.tokenShape === 'slack-rfc'
            ? {
                ...tokens,
                ok: true,
                ...(controls.slackUserId ? { user_id: controls.slackUserId } : {}),
                ...(controls.slackTeamId ? { team: { id: controls.slackTeamId } } : {}),
              }
            : controls.tokenShape === 'slack-rfc-bot-marker'
              ? { ...tokens, ok: true, bot_user_id: 'U_BOT' }
              : controls.tokenShape === 'slack-rfc-ambiguous'
                ? { ...tokens, ok: true, authed_user: { id: 'U123' } }
                : controls.tokenShape === 'slack'
                  ? {
                      ...tokens,
                      ok: true,
                      token_type: 'user',
                      scope: undefined,
                      authed_user: {
                        id: 'U123',
                        scope: controls.omitScope ? undefined : controls.scope,
                      },
                    }
                  : controls.tokenShape === 'slack-nested'
                    ? {
                        ok: true,
                        access_token: 'bot-secret-canary',
                        token_type: 'bot',
                        authed_user: { ...tokens, token_type: 'user' },
                      }
                    : controls.tokenShape === 'slack-bot'
                      ? { ...tokens, ok: true, token_type: 'bot' }
                      : controls.tokenShape === 'slack-error'
                        ? {
                            ...tokens,
                            ok: false,
                            error: 'slack-error-secret-canary',
                            token_type: 'user',
                          }
                        : tokens,
        ),
      )
    } else if (url.pathname === '/register') {
      if (controls.registrationMode === 'denied') {
        response.writeHead(400)
        response.end(
          '{"error":"invalid_client_metadata","error_description":"registration-secret-canary"}',
        )

        return
      }

      if (controls.registrationMode === 'malformed') {
        response.end('{"client_id":null,"client_secret":"registration-secret-canary"}')

        return
      }

      if (controls.registrationMode === 'lost') {
        request.socket.destroy()

        return
      }

      const registration = JSON.parse(Buffer.concat(chunks).toString())
      response.end(
        JSON.stringify({
          ...registration,
          client_id: sameOriginResource ? `registered-client-${randomUUID()}` : 'registered-client',
          ...(controls.registrationMode === 'method'
            ? { token_endpoint_auth_method: 'client_secret_basic' }
            : {}),
          ...(registration.token_endpoint_auth_method === 'none'
            ? {}
            : { client_secret: 'registered-app-secret-canary' }),
        }),
      )
    } else {
      response.writeHead(404)
      response.end('{}')
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()

  if (!address || typeof address === 'string') {
    throw new Error('Expected listener')
  }

  const transportOrigin = `http://127.0.0.1:${address.port}`
  origin = publicOrigin ?? transportOrigin
  if (sameOriginResource) {
    resource.endpoint = `${origin}/mcp`
  }
  const endpoint = (path: string) => {
    return {
      url: `${origin}${path}`,
      network: 'internal',
      allowLoopbackHttp: true,
    }
  }

  return {
    resource,
    origin,
    transportOrigin,
    traffic,
    callbacks,
    accessTokens,
    controls,
    revokeAccount(account: string) {
      for (const [token, owner] of refreshTokens) {
        if (owner === account) {
          refreshTokens.delete(token)
        }
      }
      for (const [token, owner] of accessTokens) {
        if (owner === account) {
          accessTokens.delete(token)
        }
      }
    },
    held,
    release() {
      for (const release of held.splice(0)) {
        release()
      }
    },
    setup(account = 'private') {
      return {
        appId: 'controlled-shared-app',
        issuer: origin,
        metadataEndpoint: endpoint('/metadata'),
        resourceMetadataEndpoint: endpoint('/resource-metadata'),
        authorizationEndpoint: endpoint('/authorize'),
        tokenEndpoint: endpoint('/token'),
        clientId: 'shared-client',
        clientAuthMethod: 'client_secret_post',
        clientSecret: 'app-secret-canary',
        scopes: ['read'],
        authorizationParameters: { account },
      }
    },
    async callback(authorizationUrl: string) {
      const requested = new URL(authorizationUrl)

      if (requested.origin !== origin) {
        throw new Error('Expected the fixture authorization origin.')
      }

      const target = new URL(requested.pathname + requested.search, transportOrigin)
      const response = await fetch(target, { redirect: 'manual' })

      return new URL(response.headers.get('location') ?? '')
    },
    async close() {
      this.release()
      server.closeAllConnections()
      server.close()
      await once(server, 'close')
      await resource.close()
    },
  }
}

export async function startWorkspaceOAuth(
  page: Page,
  workspace: string,
  name: string,
  appName: string,
  provider: Awaited<ReturnType<typeof upstreamOAuthFixture>>,
  options?: {
    app?: { id: string; secret: string }
    beforeSetup?: () => Promise<void>
    beforeRedirect?: (callback: URL) => Promise<void>
  },
) {
  await visitWorkspaceAppSetup(page, workspace, appName)
  await page.getByLabel('Connection name', { exact: true }).fill(name)
  await options?.beforeSetup?.()
  await page.getByRole('button', { name: 'Set up OAuth' }).click()
  const signIn = page.getByRole('button', { name: 'Sign in with provider' })
  await expect(signIn).toBeVisible()
  const authPath = new URL(page.url()).pathname
  if (options?.app) {
    await page.getByLabel('OAuth client ID', { exact: true }).fill(options.app.id)
    await page.getByLabel('OAuth client secret', { exact: true }).fill(options.app.secret)
  }
  await expect(signIn).toBeEnabled()

  await consentWorkspaceOAuth(page, provider, { beforeRedirect: options?.beforeRedirect })

  return authPath.replace(/\/authentication$/, '')
}

export async function consentWorkspaceOAuth(
  page: Page,
  provider: Awaited<ReturnType<typeof upstreamOAuthFixture>>,
  options?: {
    beforeRedirect?: ((callback: URL) => Promise<void>) | undefined
    managedGoogle?: boolean
  },
) {
  const pattern = `${provider.origin}${provider.controls.authorizationPath}?*`
  await page.route(pattern, async (route) => {
    const callback = await provider.callback(route.request().url())
    await options?.beforeRedirect?.(callback)
    await route.fulfill({ status: 302, headers: { Location: callback.href } })
  })
  try {
    await page
      .getByRole('button', { name: /^(Sign in with provider|Connect Google|Reconnect)$/ })
      .click()
    if (options?.managedGoogle) {
      await page.getByRole('button', { name: 'Continue to Google', exact: true }).click()
    }
    await expect(page.getByRole('heading', { name: 'Confirm provider access' })).toBeVisible()
  } finally {
    await page.unroute(pattern)
  }
}

export async function connectUpstream(
  installation: Awaited<ReturnType<typeof createInstallation>>,
  headers: Record<string, string>,
  upstream: Awaited<ReturnType<typeof upstreamOAuthFixture>>,
  account: string,
  settings: Record<string, unknown> = {},
  oauthSetup: unknown = upstream.setup(account),
) {
  const base = `${installation.url}/api/management/v1/connections`
  const created = await fetch(base, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      name: account,
      providerName: 'Controlled OAuth',
      endpoint: upstream.resource.endpoint,
      network: 'internal',
      allowPlaintextCredentials: true,
      protocolVersion: '2026-07-28',
      credential: { type: 'oauth' },
      ...settings,
    }),
  })
  expect(created.status).toBe(200)
  const connection = await created.json()
  const configured = await fetch(`${base}/${connection.id}/oauth/setup`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ revision: connection.revision, setup: oauthSetup }),
  })
  expect(configured.status).toBe(200)
  const setup = await configured.json()
  const started = await fetch(`${base}/${connection.id}/oauth/start`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ revision: setup.revision }),
  })
  expect(started.status).toBe(200)
  const attempt = await started.json()
  const flowCookie = started.headers
    .getSetCookie()
    .map((value) => {
      return value.split(';')[0]
    })
    .join('; ')
  const callback = await upstream.callback(attempt.authorizationUrl)
  const boundHeaders = {
    ...headers,
    Cookie: `${headers.Cookie}; ${flowCookie}`,
  }
  const staged = await fetch(`${callback.origin}${callback.pathname}/complete`, {
    method: 'POST',
    headers: boundHeaders,
    body: JSON.stringify({ query: callback.search }),
  })
  expect(staged.status).toBe(200)
  const preview = await staged.json()
  const applied = await fetch(`${base}/${connection.id}/oauth/confirm`, {
    method: 'POST',
    headers: boundHeaders,
    body: JSON.stringify({
      attemptId: preview.attemptId,
      revision: setup.revision,
      confirmUnverifiedAccount: true,
    }),
  })
  expect(applied.status).toBe(200)
  const appliedBody = await applied.json()

  return { ...connection, revision: appliedBody.revision }
}
