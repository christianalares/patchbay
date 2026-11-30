import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { access, mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { tryCatch } from '@patchbay/utils'
import { createBot, issueBotToken } from './bot-installation.js'
import { controlledClient } from './consumer-client.js'
import { githubFixture, operator } from './github-fixture.js'
import { expect, test } from './installation.js'
import {
  assertToolDenied,
  createGrantStudio,
  findTool,
  workspaceConnectionSettings,
} from './personal-mcp-fixture.js'
import { createTlsProxy } from './tls-proxy.js'
import { upstreamFixture } from './upstream.js'

async function freePort() {
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  server.close()
  await once(server, 'close')
  if (!address || typeof address === 'string') {
    throw new Error('Expected an isolated TCP port.')
  }

  return address.port
}

function runDevelopment(overrides: Record<string, string>) {
  const env = { ...process.env }
  for (const key of Object.keys(env)) {
    if (key.startsWith('PATCHBAY_')) {
      delete env[key]
    }
  }
  const child = spawn('pnpm', ['dev'], {
    cwd: fileURLToPath(new URL('../../../', import.meta.url)),
    env: { ...env, ...overrides },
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

  return {
    async ready(probe: string | (() => Promise<Response>)) {
      await expect
        .poll(
          async () => {
            if (child.exitCode !== null || child.signalCode !== null) {
              throw new Error(`pnpm dev exited before readiness:\n${output}`)
            }
            const [error, response] = await tryCatch(() =>
              typeof probe === 'string' ? fetch(probe) : probe(),
            )

            return error ? 0 : response.status
          },
          { timeout: 45_000 },
        )
        .toBe(200)
    },
    async stop(signal: NodeJS.Signals) {
      child.kill(signal)
      await expect
        .poll(() => closed, { message: `pnpm dev should stop after ${signal}`, timeout: 10_000 })
        .toBe(true)
    },
    async dispose() {
      if (!closed) {
        child.kill('SIGTERM')
      }
      const [error] = await tryCatch(() =>
        expect.poll(() => closed, { timeout: 10_000 }).toBe(true),
      )
      const pid = child.pid
      if (error && pid) {
        await tryCatch(() => process.kill(-pid, 'SIGKILL'))
      }
    },
  }
}

test('root dev starts and restarts all three entry points before GitHub setup', async ({
  installation,
  page,
}) => {
  test.setTimeout(90_000)
  const [sitePort, dashboardPort, mcpPort] = await Promise.all([freePort(), freePort(), freePort()])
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
      await expect(page.getByRole('heading', { name: 'Claim the installation' })).toBeVisible()
      await expect(page.getByText('PATCHBAY_GITHUB_CLIENT_ID', { exact: true })).toBeVisible()
      const status = await fetch(`${dashboard}/api/installation/status`)
      const current = await status.json()
      expect(current).toMatchObject({ mode: 'collaborative', setup: 'required' })
      installationId ??= current.installationId
      expect(current.installationId).toBe(installationId)
      expect(await (await fetch(metadata)).json()).toMatchObject({
        resource: `${resourceOrigin}/mcp`,
        authorization_servers: [`${dashboard}/oauth`],
      })
      const challenge = await fetch(`${resourceOrigin}/mcp`)
      expect(challenge.status).toBe(401)
      expect(challenge.headers.get('www-authenticate')).toContain(`resource_metadata="${metadata}"`)
      await expect(access(environment.PATCHBAY_DATA_DIR)).rejects.toMatchObject({ code: 'ENOENT' })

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

test('split HTTPS human MCP uses dashboard sign-in, exact resource and live authorization', async ({
  installation,
  browser,
}) => {
  test.setTimeout(90_000)
  const [sitePort, mcpPort] = await Promise.all([freePort(), freePort()])
  const mcpDirectory = join(installation.directory, 'mcp-proxy')
  await mkdir(mcpDirectory)
  const dashboard = await createTlsProxy(installation.directory, installation.url, '127.0.0.1')
  const mcpProxy = await createTlsProxy(mcpDirectory, `http://127.0.0.1:${mcpPort}`, 'localhost')
  const resource = `${mcpProxy.origin}/mcp`
  const github = await githubFixture(dashboard.origin)
  const upstream = await upstreamFixture()
  const context = await browser.newContext({ ignoreHTTPSErrors: true })
  const setupCode = join(installation.directory, 'setup-code')
  const setup = await installation
    .launch(['operator', 'setup', '--data-dir', installation.dataDir, '--output', setupCode])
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

  const development = runDevelopment({
    PATCHBAY_DEV_DATA_DIR: installation.dataDir,
    PATCHBAY_DEV_SITE_PORT: String(sitePort),
    PATCHBAY_PORT: String(installation.port),
    PATCHBAY_MCP_PORT: String(mcpPort),
    PATCHBAY_ORIGIN: dashboard.origin,
    PATCHBAY_MCP_ORIGIN: mcpProxy.origin,
    PATCHBAY_GITHUB_CLIENT_ID: github.environment.PATCHBAY_GITHUB_CLIENT_ID,
    PATCHBAY_GITHUB_CLIENT_SECRET: github.environment.PATCHBAY_GITHUB_CLIENT_SECRET,
    NODE_OPTIONS: `--import ${preload}`,
  })
  try {
    await development.ready(() => dashboard.request('/health/ready'))
    const metadataPath = '/.well-known/oauth-protected-resource/mcp'
    const issuerPath = '/.well-known/oauth-authorization-server/oauth'
    const challenge = await mcpProxy.request('/mcp')
    expect(challenge.status).toBe(401)
    expect(challenge.headers.get('www-authenticate')).toContain(
      `resource_metadata="${mcpProxy.origin}${metadataPath}"`,
    )
    expect(await (await mcpProxy.request(metadataPath)).json()).toMatchObject({
      resource,
      authorization_servers: [`${dashboard.origin}/oauth`],
    })
    expect(await (await dashboard.request(issuerPath)).json()).toMatchObject({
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
      expect(
        (
          await mcpProxy.request(path, {
            headers: {
              Host: new URL(dashboard.origin).host,
              'X-Forwarded-Host': new URL(dashboard.origin).host,
            },
          })
        ).status,
        path,
      ).toBe(404)
    }
    expect((await mcpProxy.request('/oauth/token', { method: 'POST' })).status).toBe(404)
    expect((await dashboard.request(metadataPath)).status).toBe(404)
    expect(
      (
        await mcpProxy.request('/mcp', {
          headers: {
            Host: new URL(dashboard.origin).host,
            'X-Forwarded-Host': new URL(mcpProxy.origin).host,
          },
        })
      ).status,
    ).toBe(403)

    await github.intercept(context)
    const page = await context.newPage()
    await page.goto(`${dashboard.origin}/setup`)
    await page
      .getByLabel('Setup code', { exact: true })
      .fill((await readFile(setupCode, 'utf8')).trim())
    await page.getByRole('button', { name: 'Continue with GitHub' }).click()
    await page.getByRole('button', { name: 'Confirm Installation Operator' }).click()
    await expect(page.getByRole('heading', { name: 'Personal Workspace' })).toBeVisible()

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
    expect(
      (
        await mcpProxy.request('/mcp', {
          headers: { Authorization: `Bearer ${botToken}` },
        })
      ).status,
    ).toBe(401)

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
      expect((await dashboard.request(wrongUrl.pathname + wrongUrl.search)).status).toBe(400)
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
      const { access_token: token } = await matching.json()
      const bearer = { Authorization: `Bearer ${token}` }
      expect((await dashboard.request('/mcp', { headers: bearer })).status).toBe(404)

      const mcp = new Client({ name: 'Split-origin MCP fixture', version: '1' })
      await mcp.connect(
        new StreamableHTTPClientTransport(new URL(resource), {
          fetch: proxyFetch(mcpProxy),
          requestInit: { headers: bearer },
        }),
      )
      try {
        expect((await mcp.listTools()).tools.map(({ name }) => name)).toEqual([
          'patchbay.call',
          'patchbay.describe',
          'patchbay.search',
        ])
        expect(
          (await mcp.callTool({ name: 'patchbay.search', arguments: {} })).structuredContent,
        ).toMatchObject({ items: [] })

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
        await row.getByRole('button', { name: 'Revoke authorization' }).click()
        await page.getByRole('button', { name: 'Confirm revocation' }).click()
        await expect(row.getByText('Inactive', { exact: true })).toBeVisible()
        expect((await mcpProxy.request('/mcp', { headers: bearer })).status).toBe(401)
        await expect(mcp.listTools()).rejects.toThrow()
      } finally {
        await mcp.close()
      }
    } finally {
      await client.close()
    }
    await development.stop('SIGTERM')
  } finally {
    await Promise.all([
      development.dispose(),
      context.close(),
      github.close(),
      upstream.close(),
      dashboard.close(),
      mcpProxy.close(),
    ])
  }
})
