import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { access, mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { networkInterfaces } from 'node:os'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { tryCatch } from '@patchbay/utils'
import type { Browser, Page } from '@playwright/test'
import { createBot, issueBotToken } from './bot-installation.js'
import { openClientAction } from './client-controls.js'
import { controlledClient } from './consumer-client.js'
import { githubFixture, operator } from './github-fixture.js'
import {
  availableLoopbackPort,
  type createInstallation,
  expect,
  installationEnvironment,
  test,
} from './installation.js'
import {
  assertToolDenied,
  createGrantStudio,
  findTool,
  workspaceConnectionSettings,
} from './personal-mcp-fixture.js'
import { createPostgresDatabase, postgresBin } from './postgres-installation.js'
import { retainClientAuthorization } from './retained-client-fixture.js'
import { createTlsProxy } from './tls-proxy.js'
import { upstreamFixture } from './upstream.js'
import { visitPersonalWorkspace } from './workspace-navigation.js'

const workspaceRoot = fileURLToPath(new URL('../../../', import.meta.url))

function runDevelopment(overrides: Record<string, string>) {
  const child = spawn('pnpm', ['dev'], {
    cwd: workspaceRoot,
    env: installationEnvironment({
      NODE_OPTIONS: '',
      PATCHBAY_DEV_ENV_FILE: '/dev/null',
      ...overrides,
    }),
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  child.stdout.on('data', (chunk) => {
    output += chunk
  })
  child.stderr.on('data', (chunk) => {
    output += chunk
  })
  const exited = once(child, 'close')
  let closed = false
  void exited.then(() => {
    closed = true
  })

  async function stop(signal: NodeJS.Signals) {
    child.kill(signal)
    await expect
      .poll(() => closed, { message: `pnpm dev should stop after ${signal}`, timeout: 10_000 })
      .toBe(true)
  }

  return {
    async ready(probe: string | (() => Promise<Response>)) {
      await expect
        .poll(
          async () => {
            if (child.exitCode !== null || child.signalCode !== null) {
              throw new Error(`pnpm dev exited before readiness:\n${output}`)
            }
            const [error, response] = await tryCatch(() => {
              return typeof probe === 'string' ? fetch(probe) : probe()
            })

            return error ? 0 : response.status
          },
          { timeout: 45_000 },
        )
        .toBe(200)
    },
    stop,
    async failure() {
      await expect
        .poll(() => closed, {
          message: 'pnpm dev should exit after startup failure',
          timeout: 30_000,
        })
        .toBe(true)
      expect(child.exitCode).not.toBe(0)

      return output
    },
    async dispose() {
      if (closed) {
        return
      }

      const [error] = await tryCatch(() => stop('SIGTERM'))
      const pid = child.pid
      if (error) {
        const [killError] = await tryCatch(() => {
          if (pid) {
            process.kill(-pid, 'SIGKILL')
          }
        })
        if (killError && (!('code' in killError) || killError.code !== 'ESRCH')) {
          throw killError
        }

        throw error
      }
    },
  }
}

type Installation = Awaited<ReturnType<typeof createInstallation>>
type DevelopmentDatabase = Awaited<ReturnType<typeof createPostgresDatabase>> | undefined

const developmentTest = test.extend<{
  backend: 'SQLite' | 'PostgreSQL'
  database: DevelopmentDatabase
}>({
  backend: ['SQLite', { option: true }],
  database: async ({ backend }, use) => {
    test.skip(backend === 'PostgreSQL' && !postgresBin, 'Set PATCHBAY_TEST_POSTGRES_BIN.')
    const database = backend === 'PostgreSQL' ? await createPostgresDatabase() : undefined

    try {
      await use(database)
    } finally {
      await database?.dispose()
    }
  },
})

async function verifyDevelopmentStartup({
  installation,
  page,
  database,
}: {
  installation: Installation
  page: Page
  database: DevelopmentDatabase
}) {
  test.setTimeout(90_000)
  const [sitePort, dashboardPort, mcpPort] = await Promise.all([
    availableLoopbackPort(),
    availableLoopbackPort(),
    availableLoopbackPort(),
  ])
  const site = `http://localhost:${sitePort}`
  const dashboard = `http://localhost:${dashboardPort}`
  const resourceOrigin = `http://localhost:${mcpPort}`
  const metadata = `${resourceOrigin}/.well-known/oauth-protected-resource/mcp`
  const environment = {
    PATCHBAY_DEV_DATA_DIR: installation.dataDir,
    PATCHBAY_DEV_SITE_PORT: String(sitePort),
    PATCHBAY_PORT: String(dashboardPort),
    PATCHBAY_MCP_PORT: String(mcpPort),
    PATCHBAY_DATA_DIR: join(installation.directory, 'unused-installation'),
    PATCHBAY_DATABASE_URL: 'postgresql://unused@127.0.0.1:1/unused',
    ...(database && { PATCHBAY_DEV_DATABASE_URL: database.url }),
  }
  let installationId: string | undefined

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    const development = runDevelopment(environment)
    try {
      await development.ready(`${dashboard}/health/ready`)
      await development.ready(site)
      await page.goto(site)
      await expect(page.getByRole('heading', { name: 'Patchbay', exact: true })).toBeVisible()
      await page.goto(`${dashboard}/setup`)
      const setupPanel = page.getByRole('main')
      await expect(
        setupPanel.getByRole('heading', { name: 'Claim the installation' }),
      ).toBeVisible()
      await expect(setupPanel.getByText('GITHUB_CLIENT_ID', { exact: true })).toBeVisible()
      const status = await fetch(`${dashboard}/api/installation/status`)
      const current = await status.json()
      expect(current).toMatchObject({ mode: 'collaborative', setup: 'required' })
      installationId ??= current.installationId
      expect(current.installationId).toBe(installationId)

      const sqlite = access(join(installation.dataDir, 'patchbay.sqlite'))
      if (database) {
        await expect(sqlite).rejects.toMatchObject({ code: 'ENOENT' })
        const setup = await installation
          .launch(
            [
              'operator',
              'setup',
              '--data-dir',
              installation.dataDir,
              '--output',
              join(installation.directory, 'setup-code'),
            ],
            false,
            undefined,
            {
              PATCHBAY_DATABASE_URL: database.url,
            },
          )
          .result()
        expect(setup.stderr).toContain('INSTALLATION_BUSY')
      } else {
        await sqlite
      }

      const discovery = await fetch(metadata)
      const protectedResource = await discovery.json()
      expect(protectedResource).toMatchObject({
        resource: `${resourceOrigin}/mcp`,
        authorization_servers: [`${dashboard}/oauth`],
      })
      const issuer = new URL(protectedResource.authorization_servers[0])
      const issuerResponse = await fetch(
        new URL(`/.well-known/oauth-authorization-server${issuer.pathname}`, issuer),
      )
      expect(issuerResponse.status).toBe(200)
      const issuerMetadata = await issuerResponse.json()
      expect(issuerMetadata).toMatchObject({
        issuer: issuer.href,
        authorization_endpoint: `${issuer.href}/authorize`,
        token_endpoint: `${issuer.href}/token`,
        registration_endpoint: `${issuer.href}/register`,
      })
      for (const [endpoint, method] of [
        [issuerMetadata.authorization_endpoint, 'GET'],
        [issuerMetadata.registration_endpoint, 'POST'],
        [issuerMetadata.token_endpoint, 'POST'],
      ]) {
        const unavailable = await fetch(endpoint, { method })
        expect(unavailable.status).toBe(503)
        expect(await unavailable.json()).toEqual({ error: 'temporarily_unavailable' })
      }
      const challenge = await fetch(`${resourceOrigin}/mcp`)
      expect(challenge.status).toBe(401)
      expect(challenge.headers.get('www-authenticate')).toContain(`resource_metadata="${metadata}"`)
      await expect(access(environment.PATCHBAY_DATA_DIR)).rejects.toMatchObject({
        code: 'ENOENT',
      })

      const external = Object.values(networkInterfaces())
        .flat()
        .find((address) => address?.family === 'IPv4' && !address.internal)
      if (external) {
        for (const port of [sitePort, dashboardPort, mcpPort]) {
          await expect(
            fetch(`http://${external.address}:${port}`, {
              signal: AbortSignal.timeout(2000),
            }),
          ).rejects.toThrow()
        }
      }

      await development.stop(signal)
      for (const url of [site, dashboard, resourceOrigin]) {
        await expect(fetch(url)).rejects.toThrow()
      }
    } finally {
      await development.dispose()
    }
  }
}

test('root dev releases the site and human MCP port when the dashboard cannot bind', async ({
  installation,
}) => {
  test.setTimeout(45_000)
  const [sitePort, mcpPort] = await Promise.all([availableLoopbackPort(), availableLoopbackPort()])
  const occupied = createServer()
  occupied.listen(installation.port, '127.0.0.1')
  await once(occupied, 'listening')
  const development = runDevelopment({
    PATCHBAY_DEV_DATA_DIR: installation.dataDir,
    PATCHBAY_DEV_SITE_PORT: String(sitePort),
    PATCHBAY_PORT: String(installation.port),
    PATCHBAY_MCP_PORT: String(mcpPort),
  })

  try {
    const failure = await development.failure()
    expect(failure).toContain('LISTEN_FAILED')
    expect(failure).toContain('choose --port')
    await expect(fetch(`http://localhost:${sitePort}`)).rejects.toThrow()
    await expect(fetch(`http://localhost:${mcpPort}/mcp`)).rejects.toThrow()
  } finally {
    occupied.close()
    await Promise.all([once(occupied, 'close'), development.dispose()])
  }
})

function proxyFetch(proxy: Awaited<ReturnType<typeof createTlsProxy>>): typeof fetch {
  return async (input, init) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    expect(url.origin).toBe(proxy.origin)
    const body = request.body ? await request.text() : undefined

    return proxy.request(url.pathname + url.search, {
      method: request.method,
      headers: Object.fromEntries(request.headers),
      ...(body === undefined ? {} : { body }),
    })
  }
}

async function verifySplitHttpsDevelopment({
  installation,
  browser,
  database,
}: {
  installation: Installation
  browser: Browser
  database: DevelopmentDatabase
}) {
  test.setTimeout(90_000)
  const cleanup: Array<() => Promise<unknown>> = []
  try {
    const [sitePort, mcpPort] = await Promise.all([
      availableLoopbackPort(),
      availableLoopbackPort(),
    ])
    const mcpDirectory = join(installation.directory, 'mcp-proxy')
    await mkdir(mcpDirectory)
    const dashboard = await createTlsProxy(installation.directory, installation.url, '127.0.0.1')
    cleanup.push(dashboard.close)
    const mcpProxy = await createTlsProxy(mcpDirectory, `http://127.0.0.1:${mcpPort}`, 'localhost')
    cleanup.push(mcpProxy.close)
    const resource = `${mcpProxy.origin}/mcp`
    const github = await githubFixture(dashboard.origin)
    cleanup.push(github.close)
    const upstream = await upstreamFixture()
    cleanup.push(upstream.close)
    const context = await browser.newContext({ ignoreHTTPSErrors: true })
    cleanup.push(() => context.close())
    const setupCode = join(installation.directory, 'setup-code')
    const storage: Record<string, string> = database
      ? { DATABASE_URL: database.url, AUTH_SECRET: 'test-only-development-database-secret' }
      : {}
    const setup = await installation
      .launch(
        ['operator', 'setup', '--data-dir', installation.dataDir, '--output', setupCode],
        false,
        undefined,
        storage,
      )
      .result()
    expect(setup.code, setup.stderr).toBe(0)

    // Turbo forwards NODE_OPTIONS, so load the endpoint mappings in the fixture preloader.
    const preload = join(installation.directory, 'development-transport.mjs')
    const githubTransport = new URL('./fixtures/github-transport.mjs', import.meta.url).href
    const notionTransport = new URL('./fixtures/notion-transport.mjs', import.meta.url).href
    await writeFile(
      preload,
      [
        `process.env.PATCHBAY_TEST_GITHUB_ORIGIN = ${JSON.stringify(github.environment.PATCHBAY_TEST_GITHUB_ORIGIN)}`,
        `process.env.PATCHBAY_TEST_NOTION_ORIGIN = ${JSON.stringify(new URL(upstream.endpoint).origin)}`,
        `await import(${JSON.stringify(githubTransport)})`,
        `await import(${JSON.stringify(notionTransport)})`,
      ].join('\n'),
    )

    const envFile = join(installation.directory, 'development.env')
    await writeFile(
      envFile,
      `PATCHBAY_ORIGIN=${dashboard.origin}\nPATCHBAY_MCP_ORIGIN=${mcpProxy.origin}\n`,
    )

    const development = runDevelopment({
      PATCHBAY_DEV_ENV_FILE: envFile,
      PATCHBAY_DEV_DATA_DIR: relative(workspaceRoot, installation.dataDir),
      ...storage,
      PATCHBAY_DEV_SITE_PORT: String(sitePort),
      PATCHBAY_PORT: String(installation.port),
      PATCHBAY_MCP_PORT: String(mcpPort),
      GITHUB_CLIENT_ID: github.environment.GITHUB_CLIENT_ID,
      GITHUB_CLIENT_SECRET: github.environment.GITHUB_CLIENT_SECRET,
      NODE_OPTIONS: `--import ${preload}`,
    })
    cleanup.push(() => development.dispose())
    await development.ready(() => dashboard.request('/health/ready'))
    const metadataPath = '/.well-known/oauth-protected-resource/mcp'
    const issuerPath = '/.well-known/oauth-authorization-server/oauth'
    const challenge = await mcpProxy.request('/mcp')
    expect(challenge.status).toBe(401)
    expect(challenge.headers.get('www-authenticate')).toContain(
      `resource_metadata="${mcpProxy.origin}${metadataPath}"`,
    )
    const discovery = await mcpProxy.request(metadataPath)
    const metadata = await discovery.json()
    expect(metadata).toMatchObject({
      resource,
      authorization_servers: [`${dashboard.origin}/oauth`],
    })
    const issuerDiscovery = await dashboard.request(issuerPath)
    const issuerMetadata = await issuerDiscovery.json()
    expect(issuerMetadata).toMatchObject({
      issuer: `${dashboard.origin}/oauth`,
      authorization_endpoint: `${dashboard.origin}/oauth/authorize`,
      token_endpoint: `${dashboard.origin}/oauth/token`,
      registration_endpoint: `${dashboard.origin}/oauth/register`,
    })
    for (const path of [
      '/',
      '/setup',
      '/api/auth/callback/github',
      '/api/management/v1/credentials',
      '/health/ready',
      '/assets/consumer.js',
      issuerPath,
      '/oauth/authorize',
    ]) {
      const denied = await mcpProxy.request(path, {
        headers: {
          Host: new URL(dashboard.origin).host,
          'X-Forwarded-Host': new URL(dashboard.origin).host,
        },
      })
      expect(denied.status, path).toBe(404)
    }
    const wrongListenerToken = await mcpProxy.request('/oauth/token', { method: 'POST' })
    const wrongListenerMetadata = await dashboard.request(metadataPath)
    expect(wrongListenerToken.status).toBe(404)
    expect(wrongListenerMetadata.status).toBe(404)
    const wrongHost = await mcpProxy.request('/mcp', {
      headers: {
        Host: new URL(dashboard.origin).host,
        'X-Forwarded-Host': new URL(mcpProxy.origin).host,
      },
    })
    expect(wrongHost.status).toBe(403)

    await github.intercept(context)
    const page = await context.newPage()
    await page.goto(`${dashboard.origin}/setup`)
    const codeContents = await readFile(setupCode, 'utf8')
    await page.getByLabel('Setup code', { exact: true }).fill(codeContents.trim())
    await page.getByRole('button', { name: 'Continue with GitHub' }).click()
    await page.getByRole('button', { name: 'Confirm Installation Operator' }).click()
    await visitPersonalWorkspace(page)

    if (!database) {
      await createBot(page, 'Development Bot')
      const botToken = await issueBotToken(page, 'Development token')
      const botClient = new Client({ name: 'Development Bot', version: '1' })
      await botClient.connect(
        new StreamableHTTPClientTransport(new URL('/mcp', dashboard.origin), {
          fetch: proxyFetch(dashboard),
          requestInit: { headers: { Authorization: `Bearer ${botToken}` } },
        }),
      )
      await botClient.close()
      const botDenied = await mcpProxy.request('/mcp', {
        headers: { Authorization: `Bearer ${botToken}` },
      })
      expect(botDenied.status).toBe(401)
    }

    await page.goto(`${dashboard.origin}/workspaces`)
    const studio = await createGrantStudio(page, 'Development Studio')
    const headers = {
      Origin: dashboard.origin,
      'Content-Type': 'application/json',
      'X-Patchbay-Request': '1',
    }
    const added = await context.request.post(`${dashboard.origin}/api${studio}/connections`, {
      headers,
      data: workspaceConnectionSettings('Development MCP fixture', 'development-fixture-canary'),
    })
    expect(added.status(), await added.text()).toBe(201)
    const { id: connectionId } = await added.json()
    const signedOut = await context.request.post(`${dashboard.origin}/api/identity/logout`, {
      headers,
      data: {},
    })
    expect(signedOut.status()).toBe(200)

    const client = await controlledClient(
      dashboard.origin,
      'Development client',
      'none',
      true,
      'mcp',
      proxyFetch(dashboard),
      'localhost',
    )
    try {
      const wrongResource = `${dashboard.origin}/mcp`
      const wrongAuthorization = client.authorization(wrongResource)
      const wrongUrl = new URL(wrongAuthorization.url)
      const wrongConsent = await dashboard.request(wrongUrl.pathname + wrongUrl.search)
      expect(wrongConsent.status).toBe(400)
      const authorization = client.authorization(resource)
      const exchanges = github.tokenExchanges
      await page.goto(authorization.url)
      await page.getByRole('button', { name: 'Sign in with GitHub' }).click()
      const approve = page.getByRole('button', { name: 'Authorize client', exact: true })
      await expect(approve).toBeVisible()
      expect(new URL(page.url()).origin).toBe(dashboard.origin)
      expect(github.tokenExchanges).toBe(exchanges + 1)
      await approve.click()
      await expect(page.getByRole('heading', { name: 'Client callback received' })).toBeVisible()
      expect(client.callbackCookies).toEqual([undefined])
      const callback = client.callbacks.at(-1)
      expect(callback?.searchParams.get('iss')).toBe(`${dashboard.origin}/oauth`)
      expect(callback?.searchParams.get('state')).toBe(authorization.state)
      const code = callback?.searchParams.get('code') ?? ''
      const mismatched = await client.exchange(code, authorization.verifier, wrongResource)
      expect(mismatched.status).toBe(400)
      expect(await mismatched.json()).toMatchObject({ error: 'invalid_target' })
      const matching = await client.exchange(code, authorization.verifier, resource)
      expect(matching.status, await matching.clone().text()).toBe(200)
      await retainClientAuthorization(database ?? installation.dataDir, client.id)
      const { access_token: token } = await matching.json()
      const bearer = { Authorization: `Bearer ${token}` }
      const wrongListenerResource = await dashboard.request('/mcp', { headers: bearer })
      expect(wrongListenerResource.status).toBe(404)

      const mcp = new Client({ name: 'Split-origin MCP fixture', version: '1' })
      await mcp.connect(
        new StreamableHTTPClientTransport(new URL(resource), {
          fetch: proxyFetch(mcpProxy),
          requestInit: { headers: bearer },
        }),
      )
      try {
        const listed = await mcp.listTools()
        expect(listed.tools.map(({ name }) => name)).toEqual([
          'patchbay.call',
          'patchbay.describe',
          'patchbay.search',
        ])
        const search = await mcp.callTool({ name: 'patchbay.search', arguments: {} })
        expect(search.structuredContent).toMatchObject({ items: [] })

        await page.goto(`${dashboard.origin}${studio}/connections/${connectionId}/access`)
        const grant = page.getByRole('row').filter({ hasText: operator.email })
        await expect(grant.getByText('No grant', { exact: true })).toBeVisible()
        await grant.getByRole('button', { name: 'Edit grant' }).click()
        await page.getByRole('radio', { name: 'All tools', exact: true }).check()
        await page.getByRole('button', { name: 'Save grant' }).click()
        await expect(grant.getByText('All tools', { exact: true })).toBeVisible()
        const target = await findTool(mcp, connectionId, 'search')
        const called = await mcp.callTool({
          name: 'patchbay.call',
          arguments: { ...target, arguments: { query: 'development' } },
        })
        expect(called.content).toEqual([{ type: 'text', text: 'Selected account result' }])
        expect(upstream.calls.filter(({ method }) => method === 'tools/call')).toMatchObject([
          {
            authorization: 'Bearer development-fixture-canary',
            arguments: { query: 'development' },
          },
        ])

        await grant.getByRole('button', { name: 'Edit grant' }).click()
        await page.getByRole('button', { name: 'Remove grant' }).click()
        await expect(grant.getByText('No grant', { exact: true })).toBeVisible()
        await assertToolDenied(mcp, target)
        await page.getByRole('link', { name: 'Clients', exact: true }).click()
        const row = page.getByRole('row').filter({ hasText: 'Development client' })
        await expect(page.getByText(resource, { exact: true })).toBeVisible()
        await openClientAction(page, 'Development client', 'Revoke')
        await page.getByRole('button', { name: 'Confirm revocation' }).click()
        await expect(row.getByText('Revoked', { exact: true })).toBeVisible()
        const revoked = await mcpProxy.request('/mcp', { headers: bearer })
        expect(revoked.status).toBe(401)
        await expect(mcp.listTools()).rejects.toThrow()
      } finally {
        await mcp.close()
      }
    } finally {
      await client.close()
    }
    await development.stop('SIGTERM')
  } finally {
    await Promise.all(cleanup.map((close) => close()))
  }
}

for (const backend of ['SQLite', 'PostgreSQL'] as const) {
  developmentTest.describe(`${backend} development`, () => {
    developmentTest.use({ backend })
    developmentTest(
      'root dev starts and restarts all three entry points before GitHub setup',
      async ({ installation, page, database }) => {
        return verifyDevelopmentStartup({ installation, page, database })
      },
    )
    developmentTest(
      'split HTTPS human MCP uses dashboard sign-in, exact resource and live authorization',
      async ({ installation, browser, database }) => {
        return verifySplitHttpsDevelopment({ installation, browser, database })
      },
    )
  })
}
