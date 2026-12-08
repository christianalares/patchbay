import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import {
  connectionIdSchema,
  connectionInventoryOutputSchema,
  connectionRemoveSchema,
  toolTargetSchema,
} from '@patchbay/contracts'
import { z } from 'zod'
import { openClientAction, openClientEditor } from './client-controls.js'
import { controlledClient } from './consumer-client.js'
import { githubFixture, operator } from './github-fixture.js'
import { availableLoopbackPort, createInstallation, expect, test } from './installation.js'
import { connectTriggerDev, openapiFixture, triggerListRunsTool } from './openapi.js'
import {
  assertToolDenied,
  createGrantStudio,
  findTool,
  workspaceConnectionSettings,
} from './personal-mcp-fixture.js'
import { createPostgresDatabase, postgresBin } from './postgres-installation.js'
import { retainClientAuthorization } from './retained-client-fixture.js'
import { slackUserOAuthFixture } from './slack-web-api.js'
import { createTlsProxy } from './tls-proxy.js'
import { startWorkspaceOAuth, upstreamOAuthFixture } from './upstream-oauth.js'
import { visitPersonalWorkspace, visitWorkspaceAppSetup } from './workspace-navigation.js'

type McpExchange = {
  method: string
  rpc?: string | undefined
  tool?: string | undefined
  status?: number
}

const rpcMetadata = z.object({
  method: z.string(),
  params: z.object({ name: z.string().optional() }).optional(),
})

function proxyFetch(
  proxy: Awaited<ReturnType<typeof createTlsProxy>>,
  exchanges?: McpExchange[],
): typeof fetch {
  return async (input, init) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    expect(url.origin).toBe(proxy.origin)
    const body = request.body ? await request.text() : undefined

    const response = proxy.request(url.pathname + url.search, {
      method: request.method,
      headers: Object.fromEntries(request.headers),
      ...(body === undefined ? {} : { body }),
    })
    if (!exchanges) {
      return response
    }

    const message = body ? rpcMetadata.safeParse(JSON.parse(body)).data : undefined
    const exchange: McpExchange = {
      method: request.method,
      rpc: message?.method,
      tool: message?.params?.name,
    }
    exchanges.push(exchange)
    const result = await response
    exchange.status = result.status

    return result
  }
}

test('PostgreSQL human MCP uses a saved credential through live Shared Workspace grants', async ({
  browser,
}) => {
  test.skip(!postgresBin, 'Set PATCHBAY_TEST_POSTGRES_BIN to the PostgreSQL bin directory.')
  test.setTimeout(210_000)
  const database = await createPostgresDatabase()
  const installation = await createInstallation({ PATCHBAY_DATABASE_URL: database.url })
  await installation.advanceClock(0)
  const cleanup: Array<() => Promise<unknown>> = []
  try {
    const mcpPort = await availableLoopbackPort()
    const mcpDirectory = join(installation.directory, 'mcp-proxy')
    await mkdir(mcpDirectory)
    const dashboard = await createTlsProxy(installation.directory, installation.url, '127.0.0.1')
    cleanup.push(dashboard.close)
    const mcpProxy = await createTlsProxy(mcpDirectory, `http://127.0.0.1:${mcpPort}`, 'localhost')
    cleanup.push(mcpProxy.close)
    const resource = `${mcpProxy.origin}/mcp`
    const github = await githubFixture(dashboard.origin)
    cleanup.push(github.close)
    const provider = await upstreamOAuthFixture(true, 'https://mcp.notion.com')
    const upstream = provider.resource
    provider.controls.scope = 'default'
    provider.controls.expiresIn = 60
    cleanup.push(() => provider.close())
    const trigger = await openapiFixture()
    trigger.controls.body = '{"data":[{"id":"fixture-run"}]}'
    cleanup.push(trigger.close.bind(trigger))
    const google = await upstreamOAuthFixture(false, 'https://accounts.google.com')
    google.controls.authorizationPath = '/o/oauth2/v2/auth'
    google.controls.tokenEndpoint = 'https://oauth2.googleapis.com/token'
    google.controls.scope = 'https://www.googleapis.com/auth/gmail.readonly'
    cleanup.push(() => google.close())
    const gmail = await openapiFixture()
    gmail.controls.body = '{"messages":[{"id":"fixture-message","threadId":"fixture-thread"}]}'
    cleanup.push(gmail.close.bind(gmail))
    const slack = await slackUserOAuthFixture('https://slack.com')
    cleanup.push(() => slack.close())
    const slackClientId = '123456789.987654321'
    const cloudflareOAuth = await upstreamOAuthFixture(true, 'https://mcp.cloudflare.com')
    const cloudflareScopes = [
      'user:read',
      'account:read',
      'offline_access',
      'workers-scripts.read',
      ...Array.from({ length: 40 }, (_, index) => `fixture-${index}.read`),
    ]
    cloudflareOAuth.controls.scope = cloudflareScopes.join(' ')
    const cloudflare = cloudflareOAuth.resource
    cloudflare.controls.tools = [
      { name: 'whoami', inputSchema: { type: 'object', properties: {} } },
    ]
    cleanup.push(() => cloudflareOAuth.close())
    const context = await browser.newContext({ ignoreHTTPSErrors: true })
    cleanup.push(() => context.close())
    const setupCode = join(installation.directory, 'setup-code')
    const setup = await installation
      .launch(['operator', 'setup', '--data-dir', installation.dataDir, '--output', setupCode])
      .result()
    expect(setup.code, setup.stderr).toBe(0)

    const retainedKey = await readFile(join(installation.dataDir, 'installation.key'))
    const environmentKey = retainedKey.toString('hex')
    const serve = (
      useEnvironment = false,
      dashboardPort = installation.port,
      resourcePort = mcpPort,
      resourceOrigin = mcpProxy.origin,
    ) => {
      return installation.launch(
        [
          'serve',
          '--data-dir',
          installation.dataDir,
          '--port',
          String(dashboardPort),
          '--origin',
          dashboard.origin,
          '--mcp-port',
          String(resourcePort),
          '--mcp-origin',
          resourceOrigin,
        ],
        false,
        undefined,
        {
          ...github.environment,
          ...(useEnvironment && { DATABASE_URL: database.url, AUTH_SECRET: environmentKey }),
          PATCHBAY_READINESS_HOST: 'healthcheck.railway.app',
          PATCHBAY_TEST_NOTION_ORIGIN: provider.transportOrigin,
          PATCHBAY_TEST_GOOGLE_ORIGIN: google.transportOrigin,
          PATCHBAY_TEST_GMAIL_ORIGIN: new URL(gmail.endpoint).origin,
          PATCHBAY_SLACK_CLIENT_ID: slackClientId,
          PATCHBAY_TEST_SLACK_ORIGIN: slack.transportOrigin,
          PATCHBAY_TEST_TRIGGER_ORIGIN: new URL(trigger.endpoint).origin,
          PATCHBAY_TEST_CLOUDFLARE_ORIGIN: cloudflareOAuth.transportOrigin,
          NODE_OPTIONS: `${github.environment.NODE_OPTIONS} --import ${new URL('./fixtures/notion-transport.mjs', import.meta.url).href} --import ${new URL('./fixtures/client-logo-transport.mjs', import.meta.url).href}`,
        },
      )
    }
    let server = serve()
    const ready = () => server.ready(() => dashboard.request('/health/ready'))
    await ready()
    const probeHeaders = { Host: 'healthcheck.railway.app' }
    const probe = await dashboard.request('/health/ready', { headers: probeHeaders })
    expect(probe.status).toBe(200)
    await expect(probe.json()).resolves.toEqual({ ready: true })
    const unexpectedProbe = await dashboard.request('/health/ready', {
      headers: { Host: 'unexpected.example' },
    })
    expect(unexpectedProbe.status).toBe(403)
    const setupOnProbeHost = await dashboard.request('/setup', { headers: probeHeaders })
    expect(setupOnProbeHost.status).toBe(403)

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
    const iconPath = '/patchbay-icon.png'
    const icon = await mcpProxy.request(iconPath)
    expect(icon.status).toBe(200)
    expect(icon.headers.get('content-type')).toBe('image/png')
    const image = Buffer.from(await icon.arrayBuffer())
    expect(image.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
    expect([image.readUInt32BE(16), image.readUInt32BE(20)]).toEqual([256, 256])
    expect((await dashboard.request(iconPath)).status).toBe(404)
    expect((await mcpProxy.request(iconPath, { headers: { Host: 'wrong.example' } })).status).toBe(
      403,
    )
    const issuerDiscovery = await dashboard.request(issuerPath)
    const issuerMetadata = await issuerDiscovery.json()
    expect(issuerMetadata).toMatchObject({
      issuer: `${dashboard.origin}/oauth`,
      authorization_endpoint: `${dashboard.origin}/oauth/authorize`,
      token_endpoint: `${dashboard.origin}/oauth/token`,
      registration_endpoint: `${dashboard.origin}/oauth/register`,
    })
    await github.intercept(context)
    const page = await context.newPage()
    await page.goto(`${dashboard.origin}/setup`)
    const codeContents = await readFile(setupCode, 'utf8')
    await page.getByLabel('Setup code', { exact: true }).fill(codeContents.trim())
    await page.getByRole('button', { name: 'Continue with GitHub' }).click()
    await page.getByRole('button', { name: 'Confirm Installation Operator' }).click()
    await visitPersonalWorkspace(page)
    const personalWorkspacePath = new URL(page.url()).pathname
    await expect(page.getByRole('link', { name: 'Bots', exact: true })).toHaveCount(0)

    await page.goto(`${dashboard.origin}/workspaces`)
    const studio = await createGrantStudio(page, 'PostgreSQL Studio')
    await expect(page.getByRole('link', { name: 'Bots', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Invite member', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Save Workspace name' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Save Shortcut Prefix' })).toHaveCount(0)
    const roster = page.getByRole('table', { name: 'Workspace members' })
    await expect(roster).toBeVisible()
    await expect(roster.getByRole('combobox')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Remove member' })).toHaveCount(0)
    const unavailable = await context.request.get(`${dashboard.origin}${studio}/bots`)
    expect(unavailable.status()).toBe(404)

    const headers = {
      Origin: dashboard.origin,
      'Content-Type': 'application/json',
      'X-Patchbay-Request': '1',
    }
    const connectionsUrl = `${dashboard.origin}/api${studio}/connections`
    const disposable = await context.request.post(connectionsUrl, {
      headers,
      data: workspaceConnectionSettings('Disposable Connection', 'discarded-fixture-token'),
    })
    expect(disposable.status()).toBe(201)
    const disposableBody = await disposable.json()
    const { id: disposableId, revision } = connectionRemoveSchema.strip().parse(disposableBody)
    const removed = await context.request.delete(`${connectionsUrl}/${disposableId}`, {
      headers,
      data: { revision },
    })
    expect(removed.status()).toBe(200)
    expect(await removed.json()).toEqual({ removed: true, connectionId: disposableId })

    await page
      .getByRole('navigation', { name: 'Workspace resources' })
      .getByRole('link', { name: 'Connections', exact: true })
      .click()
    await page.getByRole('link', { name: 'Add Connection', exact: true }).click()
    for (const app of [
      'Calendar',
      'Cloudflare',
      'GitHub',
      'Gmail',
      'Neon',
      'Notion',
      'Railway',
      'Slack',
      'Supabase',
      'Trigger.dev',
      'Vercel',
    ]) {
      await expect(page.getByRole('link', { name: app, exact: true })).toBeVisible()
    }
    await page.getByRole('link', { name: /Add MCP server/ }).click()
    await expect(page.getByRole('radio', { name: 'Sign in with OAuth', exact: true })).toHaveCount(
      0,
    )
    await page.getByLabel('Connection name', { exact: true }).fill('PostgreSQL MCP fixture')
    await page.getByLabel('Server URL', { exact: true }).fill('https://mcp.notion.com/mcp')
    await page.getByText('Advanced settings', { exact: true }).click()
    await page.getByLabel('Protocol revision', { exact: true }).click()
    await page.getByRole('option', { name: '2026-07-28', exact: true }).click()
    await page.getByRole('radio', { name: 'Bearer token', exact: true }).click()
    await page.getByLabel('Header value or token', { exact: true }).fill('postgres-fixture-canary')
    await page.getByRole('button', { name: 'Save Connection', exact: true }).click()
    await expect(
      page.getByRole('heading', { name: 'PostgreSQL MCP fixture', exact: true }),
    ).toBeVisible()
    const connectionPath = new URL(page.url()).pathname
    const { id: connectionId } = connectionIdSchema.parse({
      id: connectionPath.split('/').filter(Boolean).at(-1),
    })
    const saved = await context.request.get(`${dashboard.origin}/api${connectionPath}`)
    expect(saved.status()).toBe(200)
    const savedBody = await saved.text()
    expect(savedBody).not.toContain('postgres-fixture-canary')
    const triggerKey = 'trigger-fixture-environment-key'
    const triggerPath = await connectTriggerDev(page, `${dashboard.origin}${studio}`, triggerKey)
    const { id: triggerId } = connectionIdSchema.parse({ id: triggerPath.split('/').at(-1) })
    const savedTrigger = await context.request.get(`${dashboard.origin}/api${triggerPath}`)
    expect(savedTrigger.status()).toBe(200)
    expect(await savedTrigger.text()).not.toContain(triggerKey)
    expect(trigger.requests).toEqual([])
    const cloudflareKey = 'cloudflare-fixture-scoped-key'
    await visitWorkspaceAppSetup(page, `${dashboard.origin}${studio}`, 'Cloudflare')
    await expect(page.getByRole('heading', { name: 'Connect Cloudflare' })).toBeVisible()
    await page.getByRole('link', { name: 'Use an API token' }).click()
    await expect(page.getByLabel('Server URL', { exact: true })).toHaveValue(
      'https://mcp.cloudflare.com/mcp',
    )
    await page.getByLabel('Header value or token', { exact: true }).fill(cloudflareKey)
    await page.getByRole('button', { name: 'Save Connection', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Cloudflare', exact: true })).toBeVisible()
    const cloudflarePath = new URL(page.url()).pathname
    const { id: cloudflareId } = connectionIdSchema.parse({ id: cloudflarePath.split('/').at(-1) })
    const cloudflareOAuthPath = await startWorkspaceOAuth(
      page,
      `${dashboard.origin}${studio}`,
      'Cloudflare OAuth fixture',
      'Cloudflare',
      cloudflareOAuth,
    )
    const { id: cloudflareOAuthId } = connectionIdSchema.parse({
      id: cloudflareOAuthPath.split('/').at(-1),
    })
    const disclosures = page.getByRole('button', {
      name: `Reported permissions (${cloudflareScopes.length})`,
    })
    const permissions = page.getByRole('table', { name: 'Reported permissions' })
    const confirmConnection = page.getByRole('button', { name: 'Confirm Connection' })
    await expect(permissions).toBeHidden()
    await expect(confirmConnection).toBeInViewport()
    await disclosures.click()
    await expect(permissions.getByRole('row')).toHaveCount(cloudflareScopes.length + 1)
    await expect(confirmConnection).toBeInViewport()
    await page.getByRole('textbox', { name: 'Filter permissions' }).fill('workers')
    await expect(permissions.getByRole('row')).toHaveCount(2)
    await expect(permissions.getByRole('cell', { name: 'workers-scripts.read' })).toBeVisible()
    const callback = cloudflareOAuth.callbacks.at(-1)
    if (!callback) {
      throw new Error('Expected the Cloudflare authorization callback.')
    }
    const replay = await context.request.post(`${callback.origin}${callback.pathname}/complete`, {
      headers,
      data: { query: callback.search },
    })
    expect(replay.ok()).toBe(false)
    expect(cloudflareOAuth.traffic.filter(({ path }) => path === '/token')).toHaveLength(1)
    await page.getByRole('button', { name: 'Confirm Connection' }).click()
    await expect(page.getByText('Connected with OAuth')).toBeVisible()
    const notionPath = await startWorkspaceOAuth(
      page,
      `${dashboard.origin}${studio}`,
      'Notion OAuth fixture',
      'Notion',
      provider,
    )
    const { id: notionId } = connectionIdSchema.parse({ id: notionPath.split('/').at(-1) })
    await page.getByRole('button', { name: 'Reported permissions (1)', exact: true }).click()
    await expect(page.getByRole('cell', { name: 'default', exact: true })).toBeVisible()
    expect(provider.traffic.filter(({ path }) => path === '/token')).toHaveLength(1)
    provider.controls.expiresIn = 3600
    await page.getByRole('button', { name: 'Confirm Connection' }).click()
    await expect(page.getByText('Connected with OAuth')).toBeVisible()
    const oauthDetails = await context.request.get(`${dashboard.origin}/api${notionPath}`)
    expect(oauthDetails.status()).toBe(200)
    expect(await oauthDetails.text()).not.toContain('secret-canary')
    const gmailApp = { id: 'fixture-oauth-client', secret: 'fixture-google-app-secret' }
    google.controls.account = 'shared-gmail'
    google.controls.scope = 'https://www.googleapis.com/auth/gmail.modify'
    const gmailPath = await startWorkspaceOAuth(
      page,
      `${dashboard.origin}${studio}`,
      'Gmail OAuth fixture',
      'Gmail',
      google,
      {
        app: gmailApp,
        beforeSetup: () =>
          page.getByRole('radio', { name: 'Read and write' }).check({ timeout: 5000 }),
      },
    )
    const { id: gmailId } = connectionIdSchema.parse({ id: gmailPath.split('/').at(-1) })
    await page.getByRole('button', { name: 'Reported permissions (1)', exact: true }).click()
    await expect(page.getByRole('cell', { name: google.controls.scope, exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Confirm Connection' }).click()
    await expect(page.getByText('Connected with OAuth')).toBeVisible()
    // Reproduce the OpenAPI snapshot saved by a release before Gmail attachment support.
    await database.execute(`
      UPDATE connection
      SET openapi_document = (openapi_document::jsonb #- ARRAY[
        'paths', '/users/{userId}/messages/{messageId}/attachments/{id}'
      ])::text
      WHERE name = 'Gmail OAuth fixture'
    `)
    const googleTokenRequest = google.traffic.find(({ path }) => path === '/token')
    const googleCallback = `${dashboard.origin}/api/upstream/oauth/callback/google`
    expect(googleTokenRequest?.body.get('redirect_uri')).toBe(googleCallback)
    expect(googleTokenRequest?.body.get('client_id')).toBe(gmailApp.id)
    expect(googleTokenRequest?.body.get('client_secret')).toBe(gmailApp.secret)
    expect(googleTokenRequest?.body.has('resource')).toBe(false)
    expect(gmail.requests).toHaveLength(0)
    google.controls.account = 'personal-gmail'
    google.controls.scope = 'https://www.googleapis.com/auth/gmail.readonly'
    const invalidCompletions: boolean[] = []
    const priorCookies = (await context.cookies(googleCallback))
      .map(({ name, value }) => `${name}=${value}`)
      .join('; ')
    const personalGmailPath = await startWorkspaceOAuth(
      page,
      `${dashboard.origin}${personalWorkspacePath}`,
      'Personal Gmail OAuth fixture',
      'Gmail',
      google,
      {
        app: gmailApp,
        async beforeRedirect(googleResponse) {
          const data = { query: googleResponse.search }
          const wrongBrowser = await context.request.post(`${googleCallback}/complete`, {
            headers: { ...headers, Cookie: priorCookies },
            data,
          })
          invalidCompletions.push(wrongBrowser.ok())
          const wrongEndpoint = await context.request.post(
            `${callback.origin}${callback.pathname}/complete`,
            { headers, data },
          )
          invalidCompletions.push(wrongEndpoint.ok())
        },
      },
    )
    expect(new URL(page.url()).pathname).toBe(`${personalGmailPath}/authentication`)
    expect(personalGmailPath).toMatch(`${personalWorkspacePath}/connections/`)
    expect(invalidCompletions).toEqual([false, false])
    expect(
      google.traffic
        .filter(({ path }) => path === '/o/oauth2/v2/auth')
        .map(({ url }) => new URL(url).searchParams.get('scope')),
    ).toEqual([
      'https://www.googleapis.com/auth/gmail.modify',
      'https://www.googleapis.com/auth/gmail.readonly',
    ])
    expect(
      google.traffic
        .filter(({ path }) => path === '/token')
        .map(({ body }) => body.get('redirect_uri')),
    ).toEqual([googleCallback, googleCallback])
    await page.getByRole('button', { name: 'Confirm Connection' }).click()
    await expect(page.getByText('Connected with OAuth')).toBeVisible()
    const personalGmailUrl = `${dashboard.origin}/api${personalGmailPath}`
    const personalGmailDetails = await context.request.get(personalGmailUrl)
    const personalGmailBody = await personalGmailDetails.json()
    expect(personalGmailBody).toMatchObject({ gmailAttachmentUpdateAvailable: false })
    const personalGmail = connectionRemoveSchema.strip().parse(personalGmailBody)
    const removedPersonalGmail = await context.request.delete(personalGmailUrl, {
      headers,
      data: personalGmail,
    })
    expect(removedPersonalGmail.status()).toBe(200)
    await visitWorkspaceAppSetup(page, `${dashboard.origin}${personalWorkspacePath}`, 'Slack')
    await expect(page.getByText('Register a Patchbay Slack app', { exact: false })).toHaveCount(0)
    const slackCallback = `${dashboard.origin}/api/upstream/oauth/callback/slack`
    const slackPaths: string[] = []
    for (const [workspace, name] of [
      [personalWorkspacePath, 'Personal Slack'],
      [studio, 'Shared Slack'],
    ] as const) {
      const path = await startWorkspaceOAuth(
        page,
        `${dashboard.origin}${workspace}`,
        name,
        'Slack',
        slack,
        {
          async beforeRedirect(response) {
            expect(`${response.origin}${response.pathname}`).toBe(slackCallback)
            const wrongProvider = await context.request.post(`${googleCallback}/complete`, {
              headers,
              data: { query: response.search },
            })
            expect(wrongProvider.ok()).toBe(false)
            expect(slack.traffic.filter(({ path }) => path === '/token')).toHaveLength(
              slackPaths.length,
            )
          },
        },
      )
      expect(path).toContain(`${workspace}/connections/`)
      expect(new URL(page.url()).pathname).toBe(`${path}/authentication`)
      await page.getByRole('button', { name: 'Confirm Connection' }).click()
      await expect(page.getByText('Connected with OAuth')).toBeVisible()
      slackPaths.push(path)
    }
    expect(
      slack.traffic
        .filter(({ path }) => path === '/token')
        .map(({ body }) => {
          return [body.get('client_id'), body.get('redirect_uri'), body.has('client_secret')]
        }),
    ).toEqual([
      [slackClientId, slackCallback, false],
      [slackClientId, slackCallback, false],
    ])
    for (const path of slackPaths) {
      const slackUrl = `${dashboard.origin}/api${path}`
      const details = await context.request.get(slackUrl)
      const current = await details.json()
      const { revision } = connectionRemoveSchema.strip().parse(current)
      const override = await context.request.post(`${slackUrl}/oauth/start`, {
        headers,
        data: { revision, clientId: '111111111.222222222' },
      })
      expect(override.status()).toBe(400)

      const removedSlack = await context.request.delete(slackUrl, { headers, data: { revision } })
      expect(removedSlack.status()).toBe(200)
    }
    await page.goto(`${dashboard.origin}${gmailPath}/authentication`)
    await page
      .getByRole('navigation', { name: 'breadcrumb', exact: true })
      .getByRole('link', { name: 'Connections', exact: true })
      .click()
    const cloudflareRow = page.getByRole('link', { name: /Cloudflare OAuth fixture/ })
    const cloudflareDetail = await context.request.get(
      `${dashboard.origin}/api${cloudflareOAuthPath}`,
    )
    expect(await cloudflareDetail.json()).toMatchObject({ bundledProviderId: 'cloudflare' })
    await expect(cloudflareRow.locator('img')).toBeVisible()
    await expect(cloudflareRow).toContainText('No tool grant for your account')
    await cloudflareRow.click()
    await page.getByRole('link', { name: 'Access', exact: true }).click()
    await expect(page.getByText(/Everyone in this Shared Workspace/)).toBeVisible()

    const signedOut = await context.request.post(`${dashboard.origin}/api/identity/logout`, {
      headers,
      data: {},
    })
    expect(signedOut.status()).toBe(200)

    const client = await controlledClient(
      dashboard.origin,
      'Raycast MCP Client',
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
      const signIn = page.getByRole('button', { name: 'Sign in with GitHub' })
      const appIcon = page.locator('[data-slot="avatar-image"]')
      await expect(signIn).toBeVisible()
      await expect(appIcon).toBeVisible()
      const logoUrl = `${dashboard.origin}${new URL(page.url()).pathname}/logo`
      const invalidLogoRequest = await page.request.post(logoUrl, {
        headers: { Origin: dashboard.origin, 'X-Patchbay-Request': '1' },
        data: { nonce: 'invalid' },
      })
      expect(invalidLogoRequest.status()).toBe(403)
      await signIn.click()
      const approve = page.getByRole('button', { name: 'Authorize client', exact: true })
      await expect(approve).toBeVisible()
      await expect(appIcon).toBeVisible()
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
      await retainClientAuthorization(database, client.id)
      const { access_token: token, refresh_token: refreshToken } = await matching.json()
      expect(typeof refreshToken).toBe('string')
      const bearer = { Authorization: `Bearer ${token}` }
      const wrongListenerResource = await dashboard.request('/mcp', { headers: bearer })
      expect(wrongListenerResource.status).toBe(404)

      const expectedIcons = [
        { src: `${mcpProxy.origin}${iconPath}`, mimeType: 'image/png', sizes: ['256x256'] },
      ]
      const modern = new Client(
        { name: 'Modern MCP fixture', version: '1' },
        { versionNegotiation: { mode: { pin: '2026-07-28' } } },
      )
      try {
        await modern.connect(
          new StreamableHTTPClientTransport(new URL(resource), {
            fetch: proxyFetch(mcpProxy),
            requestInit: { headers: bearer },
          }),
        )
        expect(modern.getServerVersion()?.icons).toEqual(expectedIcons)
      } finally {
        await modern.close()
      }

      const mcpExchanges: McpExchange[] = []
      const mcp = new Client({ name: 'Split-origin MCP fixture', version: '1' })
      try {
        await mcp.connect(
          new StreamableHTTPClientTransport(new URL(resource), {
            fetch: proxyFetch(mcpProxy, mcpExchanges),
            requestInit: {
              headers: {
                ...bearer,
                'User-Agent': 'PatchbayActivityFixture/1.0',
                'X-Forwarded-For': '203.0.113.91',
              },
            },
          }),
        )
        expect(mcp.getInstructions()).toContain('The Built-in Patchbay Connection')
        expect(mcp.getServerVersion()?.icons).toEqual(expectedIcons)
        const listed = await mcp.listTools()
        expect(listed.tools.map(({ name }) => name)).toEqual([
          'patchbay.call',
          'patchbay.describe',
          'patchbay.search',
        ])
        expect(listed.tools[2]?.description).toContain('{"kind":"built-in-tools"}')
        expect(listed.tools[2]?.description).toContain('{"kind":"connections"}')
        expect(listed.tools[2]?.description).not.toContain('Patchbay skills')
        const search = await mcp.callTool({ name: 'patchbay.search', arguments: {} })
        expect(search.structuredContent).toMatchObject({ items: [] })
        const ungrantedInventory = await mcp.callTool({
          name: 'patchbay.search',
          arguments: { kind: 'connections', query: 'PostgreSQL MCP fixture' },
        })
        expect(ungrantedInventory.structuredContent).toEqual({ connections: [] })
        expect(upstream.calls).toEqual([])

        await page.goto(`${dashboard.origin}${connectionPath}`)
        await page.getByRole('button', { name: 'Refresh tools', exact: true }).click()
        await expect(page.getByText(/Tools refreshed\./)).toBeVisible()
        await page.getByRole('link', { name: 'Tools', exact: true }).click()
        await expect(page.getByText('search', { exact: true })).toBeVisible()
        await expect(page.getByRole('link', { name: 'Review search', exact: true })).toHaveCount(0)
        await page.getByRole('link', { name: 'Access', exact: true }).click()
        const grant = page.getByRole('row').filter({ hasText: operator.email })
        await expect(grant.getByText('No grant', { exact: true })).toBeVisible()
        await grant.getByRole('button', { name: 'Edit grant' }).click()
        await expect(page.getByRole('radio', { name: 'Read-only', exact: true })).toBeChecked()
        await expect(page.getByText(/Unclassified tools stay blocked/)).toBeVisible()
        await expect(page.getByText(/Choose Selected tools for specific tools/)).toBeVisible()
        await page.getByRole('button', { name: 'Save grant' }).click()
        await expect(grant.getByText('Read-only', { exact: true })).toBeVisible()
        const readOnlySearch = await mcp.callTool({ name: 'patchbay.search', arguments: {} })
        expect(readOnlySearch.structuredContent).toMatchObject({ items: [] })

        await grant.getByRole('button', { name: 'Edit grant' }).click()
        await page.getByRole('radio', { name: 'Selected tools', exact: true }).check()
        await page.getByRole('checkbox', { name: 'search', exact: true }).check()
        await page.getByRole('button', { name: 'Save grant' }).click()
        await expect(grant.getByText('Selected tools', { exact: true })).toBeVisible()
        const target = await findTool(mcp, connectionId, 'search')
        const accessPage = page.url()
        const review = await page.goto(
          `${dashboard.origin}${connectionPath}/tools/${target.toolId}`,
        )
        expect(review?.status()).toBe(404)
        await page.goto(accessPage)

        await grant.getByRole('button', { name: 'Edit grant' }).click()
        await page.getByRole('radio', { name: 'All tools', exact: true }).check()
        await page.getByRole('button', { name: 'Save grant' }).click()
        await expect(grant.getByText('All tools', { exact: true })).toBeVisible()
        expect(await findTool(mcp, connectionId, 'search')).toEqual(target)
        await expect(
          mcp.callTool({
            name: 'patchbay.call',
            arguments: { ...target, arguments: { query: 42 } },
          }),
        ).rejects.toMatchObject({ data: { code: 'INPUT_INVALID' } })
        const called = await mcp.callTool({
          name: 'patchbay.call',
          arguments: { ...target, arguments: { query: 'postgres' } },
        })
        expect(called.content).toEqual([{ type: 'text', text: 'Selected account result' }])
        expect(upstream.calls.filter(({ method }) => method === 'tools/call')).toMatchObject([
          {
            authorization: 'Bearer postgres-fixture-canary',
            arguments: { query: 'postgres' },
          },
        ])

        expect(JSON.stringify(called)).not.toContain('postgres-fixture-canary')
        const activity = await context.newPage()
        await activity.goto(`${dashboard.origin}/activity`)
        const activityTable = activity.getByRole('table', { name: 'Activity calls' })
        const call = activityTable.getByRole('row').filter({ hasText: 'PostgreSQL MCP fixture' })
        await expect(activityTable.getByRole('columnheader').first()).toHaveText('Client')
        await expect(
          call.getByText('search', { exact: true }).filter({ visible: true }),
        ).toBeVisible()
        await expect(call.getByText('Completed', { exact: true })).toBeVisible()
        await expect(activityTable.getByText('Failed', { exact: true })).toHaveCount(0)
        await test.step('Zoom into a live Activity bucket without changing its count scale', async () => {
          const chart = activity.getByRole('region', { name: /Call volume chart/ })
          const bucket = chart
            .getByRole('button', { name: /\b1 completed, 0 failed, 0 outcome unknown$/ })
            .last()
          await expect(bucket).toBeVisible()
          const label = (await bucket.getAttribute('aria-label')) ?? ''
          const barHeight = await bucket
            .locator(':scope > span')
            .evaluate((bar) => bar.style.height)
          expect(Number.parseFloat(barHeight)).toBeLessThan(100)
          await bucket.press('Enter', { timeout: 5000 })
          const resetRange = activity.getByRole('button', { name: 'Reset to default' })
          await expect(resetRange).toBeVisible()
          await expect(chart.getByRole('button')).toHaveCount(1)
          const zoomedBucket = chart.getByRole('button', { name: label, exact: true })
          await expect(zoomedBucket.locator(':scope > span')).toHaveAttribute(
            'style',
            `height: ${barHeight};`,
          )
          await expect(call.getByText('Completed', { exact: true })).toBeVisible()
          await resetRange.click({ timeout: 5000 })
        })
        await activity.getByRole('button', { name: 'Columns', exact: true }).click()
        for (const name of ['IP address', 'User-Agent', 'Duration']) {
          await activity.getByRole('checkbox', { name, exact: true }).click()
        }
        await activity.keyboard.press('Escape')
        await expect(call.getByText('127.0.0.1', { exact: true })).toBeVisible()
        await expect(call.getByText('PatchbayActivityFixture/1.0', { exact: true })).toBeVisible()
        await expect(call.getByText(/^[\d,]+ ms$/)).toBeVisible()
        await expect(activityTable.getByText('203.0.113.91', { exact: true })).toHaveCount(0)
        await expect(activityTable).not.toContainText('postgres-fixture-canary')
        const workspaceFilter = activity.getByRole('combobox', { name: 'Filter by workspace' })
        await workspaceFilter.click()
        await activity.getByRole('option', { name: 'Personal Workspace' }).click()
        await expect(workspaceFilter).toHaveAttribute('aria-expanded', 'false')
        await expect(activity.getByText('No recent tool calls in this view.')).toBeVisible()
        await activity.close()
        await server.stop()
        server = serve(true)
        await ready()
        await page.reload()
        await expect(grant.getByText('All tools', { exact: true })).toBeVisible()
        expect(await findTool(mcp, connectionId, 'search')).toEqual(target)
        expect((await client.refresh(refreshToken, `${resource}/`)).status).toBe(400)
        const refreshed = await client.refresh(refreshToken, resource)
        expect(refreshed.status, await refreshed.clone().text()).toBe(200)
        const { refresh_token: rotatedRefresh } = await refreshed.json()
        expect(typeof rotatedRefresh).toBe('string')
        expect(rotatedRefresh).not.toBe(refreshToken)

        const peerDashboardPort = await availableLoopbackPort()
        const peerMcpPort = await availableLoopbackPort()
        const peerDashboard = `http://127.0.0.1:${peerDashboardPort}`
        const peerMcp = `http://127.0.0.1:${peerMcpPort}`
        const peerReady = () => dashboard.request('/health/ready')
        const local = serve(true, peerDashboardPort, peerMcpPort, 'https://other.example.test')
        dashboard.routeTo(peerDashboard)
        await local.ready(peerReady)
        const localClients = await context.newPage()
        await localClients.goto(`${dashboard.origin}/clients`)
        await expect(
          localClients.getByRole('heading', { name: 'Clients', exact: true }),
        ).toBeVisible()
        await expect(localClients.getByText('Raycast MCP Client', { exact: true })).toHaveCount(0)
        await localClients.close()
        await local.stop()
        const peer = serve(true, peerDashboardPort, peerMcpPort)
        await peer.ready(peerReady)
        dashboard.routeTo(installation.url)

        const triggerPage = await context.newPage()
        await triggerPage.goto(`${dashboard.origin}${triggerPath}/access`)
        const triggerGrant = triggerPage.getByRole('row').filter({ hasText: operator.email })
        await triggerGrant.getByRole('button', { name: 'Edit grant' }).click()
        await triggerPage.getByRole('radio', { name: 'All tools', exact: true }).check()
        await triggerPage.getByRole('button', { name: 'Save grant' }).click()
        await expect(triggerGrant.getByText('All tools', { exact: true })).toBeVisible()
        const triggerTool = await findTool(mcp, triggerId, triggerListRunsTool)
        const triggerCall = await mcp.callTool({
          name: 'patchbay.call',
          arguments: { ...triggerTool, arguments: {} },
        })
        expect(triggerCall.structuredContent).toEqual({ data: [{ id: 'fixture-run' }] })
        expect(trigger.requests).toMatchObject([
          {
            method: 'GET',
            url: '/api/v1/runs',
            headers: { authorization: `Bearer ${triggerKey}` },
          },
        ])
        await triggerGrant.getByRole('button', { name: 'Edit grant' }).click()
        await triggerPage.getByRole('button', { name: 'Remove grant' }).click()
        await expect(triggerGrant.getByText('No grant', { exact: true })).toBeVisible()
        await assertToolDenied(mcp, triggerTool)
        expect(trigger.requests).toHaveLength(1)

        await triggerPage.goto(`${dashboard.origin}${cloudflarePath}/access`)
        const cloudflareGrant = triggerPage.getByRole('row').filter({ hasText: operator.email })
        await cloudflareGrant.getByRole('button', { name: 'Edit grant' }).click()
        await triggerPage.getByRole('radio', { name: 'All tools', exact: true }).check()
        await triggerPage.getByRole('button', { name: 'Save grant' }).click()
        await expect(cloudflareGrant.getByText('All tools', { exact: true })).toBeVisible()
        const cloudflareTool = await findTool(mcp, cloudflareId, 'whoami')
        const cloudflareCall = await mcp.callTool({
          name: 'patchbay.call',
          arguments: { ...cloudflareTool, arguments: {} },
        })
        expect(cloudflareCall.content).toEqual([{ type: 'text', text: 'Selected account result' }])
        expect(cloudflare.calls.filter(({ method }) => method === 'tools/call')).toMatchObject([
          { authorization: `Bearer ${cloudflareKey}`, toolName: 'whoami' },
        ])
        await triggerPage.goto(`${dashboard.origin}${cloudflareOAuthPath}/access`)
        await cloudflareGrant.getByRole('button', { name: 'Edit grant' }).click()
        await triggerPage.getByRole('radio', { name: 'All tools', exact: true }).check()
        await triggerPage.getByRole('button', { name: 'Save grant' }).click()
        await expect(cloudflareGrant.getByText('All tools', { exact: true })).toBeVisible()
        const cloudflareOAuthTool = await findTool(mcp, cloudflareOAuthId, 'whoami')
        expect(
          (
            await mcp.callTool({
              name: 'patchbay.call',
              arguments: { ...cloudflareOAuthTool, arguments: {} },
            })
          ).content,
        ).toEqual([{ type: 'text', text: 'Selected account result' }])
        expect(
          cloudflare.calls.filter(({ method }) => method === 'tools/call').at(-1),
        ).toMatchObject({
          authorization: 'Bearer access-private-secret-canary',
          toolName: 'whoami',
        })
        await triggerPage.goto(`${dashboard.origin}${cloudflareOAuthPath}/authentication`)
        await triggerPage.getByRole('button', { name: 'Disconnect', exact: true }).click()
        await expect(
          triggerPage.getByRole('button', { name: 'Sign in with provider' }),
        ).toBeVisible()
        const beforeDisconnectCheck = cloudflare.calls.length
        await expect(
          mcp.callTool({ name: 'patchbay.search', arguments: { connectionId: cloudflareOAuthId } }),
        ).rejects.toMatchObject({ data: { code: 'CONNECTION_REAUTH_REQUIRED' } })
        expect(cloudflare.calls).toHaveLength(beforeDisconnectCheck)
        await triggerPage.close()

        const accessUrl = page.url()
        const notionProbe = () =>
          context.request.post(`${dashboard.origin}/api${notionPath}/probe`, { headers, data: {} })
        await installation.advanceClock(60_000)
        provider.controls.holdToken = true
        const firstProbe = notionProbe()
        try {
          await expect.poll(() => provider.held.length).toBe(1)
          dashboard.routeTo(peerDashboard)
          const secondProbe = notionProbe()
          provider.controls.holdToken = false
          provider.release()
          const results = await Promise.all([firstProbe, secondProbe])
          for (const result of results) {
            expect(result.status(), await result.text()).toBe(200)
          }
        } finally {
          provider.controls.holdToken = false
          provider.release()
          dashboard.routeTo(installation.url)
          await firstProbe
        }
        await page.goto(`${dashboard.origin}${notionPath}/access`)
        const notionGrant = page.getByRole('row').filter({ hasText: operator.email })
        await notionGrant.getByRole('button', { name: 'Edit grant' }).click()
        await page.getByRole('radio', { name: 'All tools' }).check()
        await page.getByRole('button', { name: 'Save grant' }).click()
        const notionTool = await findTool(mcp, notionId, 'search')
        const notionResult =
          await test.step('Invoke Notion with the refreshed OAuth credential', async () => {
            const trafficStart = provider.traffic.length
            const callsStart = upstream.calls.length
            try {
              return await mcp.callTool({
                name: 'patchbay.call',
                arguments: { ...notionTool, arguments: { query: 'oauth fixture' } },
              })
            } catch (error) {
              console.error(
                'Notion fixture request paths',
                provider.traffic.slice(trafficStart).map(({ path }) => path),
              )
              console.error(
                'Notion upstream methods',
                upstream.calls.slice(callsStart).map(({ method }) => method),
              )
              throw error
            }
          })
        expect(notionResult.isError).not.toBe(true)
        expect(
          provider.traffic.filter(
            ({ path, body }) => path === '/token' && body.get('grant_type') === 'refresh_token',
          ),
        ).toHaveLength(1)
        expect(
          upstream.calls.some(
            ({ method, authorization }) =>
              method === 'tools/call' &&
              authorization === 'Bearer access-private-rotated-secret-canary',
          ),
        ).toBe(true)
        await page.goto(`${dashboard.origin}${gmailPath}/access`)
        const gmailGrant = page.getByRole('row').filter({ hasText: operator.email })
        await gmailGrant.getByRole('button', { name: 'Edit grant' }).click()
        await page.getByRole('radio', { name: 'All tools' }).check()
        await page.getByRole('button', { name: 'Save grant' }).click()
        await expect(gmailGrant.getByText('All tools', { exact: true })).toBeVisible()
        const gmailTool = await findTool(
          mcp,
          gmailId,
          JSON.stringify(['openapi', 'GET', '/users/{userId}/messages']),
        )
        const gmailResult = await mcp.callTool({
          name: 'patchbay.call',
          arguments: { ...gmailTool, arguments: { path: { userId: 'me' } } },
        })
        expect(gmailResult.structuredContent).toEqual({
          messages: [{ id: 'fixture-message', threadId: 'fixture-thread' }],
        })
        expect(gmail.requests).toMatchObject([
          {
            method: 'GET',
            url: '/gmail/v1/users/me/messages',
            headers: { authorization: 'Bearer access-shared-gmail-secret-canary' },
          },
        ])
        const readMessage = await findTool(
          mcp,
          gmailId,
          JSON.stringify(['openapi', 'GET', '/users/{userId}/messages/{id}']),
        )
        gmail.controls.body =
          '{"id":"fixture-message","threadId":"fixture-thread","snippet":"hello"}'
        const message = await mcp.callTool({
          name: 'patchbay.call',
          arguments: {
            ...readMessage,
            arguments: {
              path: { userId: 'me', id: 'fixture-message' },
              query: { format: 'full' },
            },
          },
        })
        expect(message.structuredContent).toMatchObject({ id: 'fixture-message', snippet: 'hello' })
        const attachmentKey = JSON.stringify([
          'openapi',
          'GET',
          '/users/{userId}/messages/{messageId}/attachments/{id}',
        ])
        await expect(findTool(mcp, gmailId, attachmentKey)).rejects.toThrow(
          'Expected permitted tool',
        )

        const googleExchanges = google.traffic.filter(({ path }) => path === '/token').length
        await page.goto(`${dashboard.origin}${gmailPath}`)
        await page.getByRole('button', { name: 'Refresh tools', exact: true }).click()
        await expect(page.getByText('Tools refreshed. 5 supported tools.')).toBeVisible()
        await expect(findTool(mcp, gmailId, attachmentKey)).rejects.toThrow(
          'Expected permitted tool',
        )

        await page.getByRole('button', { name: 'Enable Gmail attachments', exact: true }).click()
        await expect(page.getByText('Tools refreshed. 6 supported tools.')).toBeVisible()
        expect(google.traffic.filter(({ path }) => path === '/token')).toHaveLength(googleExchanges)
        expect(gmail.requests).toHaveLength(2)

        const refreshedReadMessage = await findTool(
          mcp,
          gmailId,
          JSON.stringify(['openapi', 'GET', '/users/{userId}/messages/{id}']),
        )
        expect(refreshedReadMessage).toEqual(readMessage)
        const getAttachment = await findTool(mcp, gmailId, attachmentKey)
        gmail.controls.body = '{"size":3,"data":"-_8A"}'
        const attachment = await mcp.callTool({
          name: 'patchbay.call',
          arguments: {
            ...getAttachment,
            arguments: {
              path: { userId: 'me', messageId: 'fixture-message', id: 'fixture-attachment' },
            },
          },
        })
        expect(attachment.structuredContent).toEqual({ size: 3, data: '-_8A' })

        const send = await findTool(
          mcp,
          gmailId,
          JSON.stringify(['openapi', 'POST', '/users/me/messages/send']),
        )
        const draft = {
          from: 'sender@example.com',
          to: ['recipient@example.com'],
          subject: 'Test message',
          text: 'Hello from the Gmail fixture.',
        }
        await expect(
          mcp.callTool({
            name: 'patchbay.call',
            arguments: {
              ...send,
              arguments: { body: { ...draft, subject: 'Hello\r\nBcc: other@example.com' } },
            },
          }),
        ).rejects.toMatchObject({ data: { code: 'INPUT_INVALID' } })
        gmail.controls.body = '{"id":"fixture-sent","threadId":"fixture-thread"}'
        const sent = await mcp.callTool({
          name: 'patchbay.call',
          arguments: { ...send, arguments: { body: draft } },
        })
        expect(sent.structuredContent).toEqual({ id: 'fixture-sent', threadId: 'fixture-thread' })
        const archive = await findTool(
          mcp,
          gmailId,
          JSON.stringify(['openapi', 'POST', '/users/me/threads/{id}/modify']),
        )
        gmail.controls.body = '{"id":"fixture-thread"}'
        const archived = await mcp.callTool({
          name: 'patchbay.call',
          arguments: { ...archive, arguments: { path: { id: 'fixture-thread' } } },
        })
        expect(archived.structuredContent).toEqual({ id: 'fixture-thread' })
        expect(gmail.requests.slice(1)).toMatchObject([
          {
            method: 'GET',
            url: '/gmail/v1/users/me/messages/fixture-message?format=full',
            headers: { authorization: 'Bearer access-shared-gmail-secret-canary' },
          },
          {
            method: 'GET',
            url: '/gmail/v1/users/me/messages/fixture-message/attachments/fixture-attachment',
            headers: { authorization: 'Bearer access-shared-gmail-secret-canary' },
          },
          {
            method: 'POST',
            url: '/gmail/v1/users/me/messages/send?fields=id%2CthreadId',
            headers: { authorization: 'Bearer access-shared-gmail-secret-canary' },
          },
          {
            method: 'POST',
            url: '/gmail/v1/users/me/threads/fixture-thread/modify?fields=id',
            headers: { authorization: 'Bearer access-shared-gmail-secret-canary' },
            body: '{"removeLabelIds":["INBOX"]}',
          },
        ])
        const rawEmail = JSON.parse(gmail.requests[3]?.body ?? '').raw
        const email = Buffer.from(rawEmail, 'base64url').toString('utf8')
        expect(email).toContain('From: sender@example.com\r\n')
        expect(email).toContain('To: recipient@example.com\r\n')
        expect(email).toContain('Subject: Test message\r\n')
        expect(email).toContain('Hello from the Gmail fixture.')

        const personalConnections = []
        for (const name of ['Gmail Hidden Village', 'Gmail Kodiak', 'Gmail Privat']) {
          const created = await context.request.post(
            `${dashboard.origin}/api${personalWorkspacePath}/connections`,
            {
              headers,
              data: {
                ...workspaceConnectionSettings(name, 'fixture-inventory-key'),
                providerName: 'Gmail',
              },
            },
          )
          expect(created.status()).toBe(201)
          const { id } = connectionIdSchema.strip().parse(await created.json())
          personalConnections.push({
            connectionId: id,
            connectionName: name,
            providerName: 'Gmail',
            workspaceName: 'Personal Workspace',
          })
        }

        const beforeInventory = upstream.calls.length
        const inventory = async (args = {}) => {
          const result = await mcp.callTool({
            name: 'patchbay.search',
            arguments: { kind: 'connections', ...args },
          })

          return connectionInventoryOutputSchema.parse(result.structuredContent)
        }
        const firstPage = await inventory()
        expect(firstPage.nextCursor).toBeUndefined()
        expect(firstPage.connections.slice(0, 3)).toEqual(personalConnections)
        expect(firstPage.connections).toContainEqual({
          connectionId,
          connectionName: 'PostgreSQL MCP fixture',
          providerName: 'MCP server',
          workspaceName: 'PostgreSQL Studio',
        })
        const builtIn = await mcp.callTool({
          name: 'patchbay.search',
          arguments: { kind: 'built-in-tools' },
        })
        expect(builtIn.structuredContent).toMatchObject({
          items: [{ connectionName: 'Patchbay', toolName: 'connections.list' }],
        })
        const bootstrap = await mcp.callTool({
          name: 'patchbay.search',
          arguments: { query: 'Patchbay connections' },
        })
        expect(bootstrap.structuredContent).toEqual(builtIn.structuredContent)
        const {
          items: [inventoryTarget],
        } = z
          .object({ items: z.tuple([toolTargetSchema.strip()]) })
          .parse(builtIn.structuredContent)
        const details = await mcp.callTool({
          name: 'patchbay.describe',
          arguments: inventoryTarget,
        })
        expect(details.structuredContent).toMatchObject({
          untrusted: false,
          classification: { value: 'read-only', provenance: 'release' },
        })
        const { definitionFingerprint } = z
          .object({ definitionFingerprint: z.string() })
          .parse(details.structuredContent)
        const listBuiltIn = await mcp.callTool({
          name: 'patchbay.call',
          arguments: {
            ...inventoryTarget,
            definitionFingerprint,
            arguments: {},
          },
        })
        expect(listBuiltIn.structuredContent).toEqual(firstPage)
        const limited = await inventory({ limit: 1 })
        expect(limited.nextCursor).toEqual(expect.any(String))
        const continued = await inventory({ limit: 1, cursor: limited.nextCursor })
        expect(continued.connections).toEqual(personalConnections.slice(1, 2))
        expect(upstream.calls).toHaveLength(beforeInventory)

        await page.goto(accessUrl)
        await page.getByRole('link', { name: 'Clients', exact: true }).click()
        const editor = await openClientEditor(page, 'Raycast MCP Client')
        const selectedWorkspace = editor.getByRole('checkbox', {
          name: 'PostgreSQL Studio (Shared)',
        })
        await expect(selectedWorkspace).toBeChecked()
        await selectedWorkspace.click()
        await expect(selectedWorkspace).not.toBeChecked()
        expect(await inventory()).toEqual({ connections: personalConnections })
        await expect(inventory({ limit: 1, cursor: limited.nextCursor })).rejects.toMatchObject({
          data: { code: 'SEARCH_CHANGED' },
        })
        expect(upstream.calls).toHaveLength(beforeInventory)
        await assertToolDenied(mcp, target)
        await assertToolDenied(mcp, getAttachment)
        await assertToolDenied(mcp, send)
        await assertToolDenied(mcp, archive)
        expect(gmail.requests).toHaveLength(5)
        await selectedWorkspace.click()
        await expect(selectedWorkspace).toBeChecked()
        await editor.getByRole('textbox', { name: 'Client name' }).fill('Studio Client')
        await editor.getByRole('button', { name: 'Save name' }).click()
        await expect(editor).toHaveCount(0)
        await page.goto(accessUrl)

        const invoke = (query: string) =>
          mcp.callTool({
            name: 'patchbay.call',
            arguments: { ...target, arguments: { query } },
          })
        const callCount = () =>
          upstream.calls.filter(
            ({ method, authorization }) =>
              method === 'tools/call' && authorization === 'Bearer postgres-fixture-canary',
          ).length
        const removeGrant = async () => {
          await grant.getByRole('button', { name: 'Edit grant' }).click()
          await page.getByRole('button', { name: 'Remove grant' }).click()
          await expect(grant.getByText('No grant', { exact: true })).toBeVisible()
        }
        const addGrant = async () => {
          await grant.getByRole('button', { name: 'Edit grant' }).click()
          await page.getByRole('radio', { name: 'All tools', exact: true }).check()
          await page.getByRole('button', { name: 'Save grant' }).click()
          await expect(grant.getByText('All tools', { exact: true })).toBeVisible()
        }

        upstream.controls.callMode = 'hold'
        // Four calls occupy the same authorization on the first server. Route the
        // fifth request and subsequent MCP checks to the peer sharing its database.
        const held: Promise<unknown>[] = []
        try {
          for (let slot = 0; slot < 4; slot++) {
            held.push(
              invoke('in flight').then(
                (value) => ({ value }),
                (error: unknown) => ({ error }),
              ),
            )
            await expect.poll(callCount).toBe(slot + 2)
          }
          mcpProxy.routeTo(peerMcp)
          await expect(
            mcp.callTool({ name: 'patchbay.search', arguments: {} }),
          ).rejects.toMatchObject({
            data: { code: 'SERVER_BUSY' },
          })
          await removeGrant()
          for (const call of held) {
            upstream.release(1)
            await expect(call).resolves.toMatchObject({
              value: { content: [{ type: 'text', text: 'Selected account result' }] },
            })
          }
        } finally {
          delete upstream.controls.callMode
          upstream.release()
        }
        const renamedActivity = await context.newPage()
        await renamedActivity.goto(`${dashboard.origin}/activity`)
        const restoredWorkspace = renamedActivity.getByRole('combobox', {
          name: 'Filter by workspace',
        })
        await expect(restoredWorkspace).toContainText('Personal Workspace')
        await restoredWorkspace.click()
        await renamedActivity.getByRole('option', { name: 'All workspaces', exact: true }).click()
        const renamedCall = renamedActivity
          .getByRole('table', { name: 'Activity calls' })
          .getByRole('row')
          .filter({ hasText: 'Studio Client' })
          .first()
        await expect(renamedCall.locator('[data-slot="avatar-image"]')).toBeVisible()
        await renamedActivity.close()
        const beforeDenied = upstream.calls.length
        await assertToolDenied(mcp, target)
        expect(upstream.calls).toHaveLength(beforeDenied)
        await addGrant()

        const discoverCount = () =>
          upstream.calls.filter(({ method }) => method === 'server/discover').length
        const invocationHandshake = discoverCount() + 2
        upstream.controls.holdDiscoverNumber = invocationHandshake
        const pending = invoke('preparing before revocation').then(
          (value) => ({ value }),
          (error: unknown) => ({ error }),
        )
        await expect.poll(discoverCount).toBe(invocationHandshake)
        await page.getByRole('link', { name: 'Clients', exact: true }).click()
        const row = page.getByRole('row').filter({ hasText: 'Studio Client' })
        await expect(row.locator('[data-slot="avatar-image"]')).toBeVisible()
        await expect(page.getByText(resource, { exact: true })).toBeVisible()
        await openClientAction(page, 'Studio Client', 'Revoke')
        await page.getByRole('button', { name: 'Confirm revocation' }).click()
        await expect(row.getByText('Revoked', { exact: true })).toBeVisible()
        await page.reload()
        await expect(row.locator('[data-slot="avatar-image"]')).toBeVisible()
        delete upstream.controls.holdDiscoverNumber
        upstream.release()
        const denied = await pending
        expect(denied).toMatchObject({ error: { data: { code: 'TOOL_UNAVAILABLE' } } })
        expect(denied).not.toMatchObject({ error: { data: { mayHaveExecuted: true } } })
        expect(callCount()).toBe(5)
        expect((await client.refresh(rotatedRefresh, resource)).status).toBe(400)
        const revoked = await mcpProxy.request('/mcp', { headers: bearer })
        expect(revoked.status).toBe(401)
        await expect(mcp.listTools()).rejects.toThrow()
        await expect(invoke('after revocation')).rejects.toThrow()
        expect(callCount()).toBe(5)
        await openClientAction(page, 'Studio Client', 'Delete')
        await page.getByRole('button', { name: 'Delete client entry' }).click()
        await expect(row).toHaveCount(0)
        mcpProxy.routeTo(`http://127.0.0.1:${mcpPort}`)
        await peer.stop()
        await server.stop()
        server = serve(true)
        await ready()
        expect((await mcpProxy.request('/mcp', { headers: bearer })).status).toBe(401)
        expect((await client.refresh(rotatedRefresh, resource)).status).toBe(400)
        await page.reload()
        await expect(row).toHaveCount(0)

        const oneTime = client.authorization(resource)
        await page.goto(oneTime.url)
        await page.getByRole('button', { name: 'Authorize client', exact: true }).click()
        await expect(page.getByRole('heading', { name: 'Client callback received' })).toBeVisible()
        const oneTimeCode = client.callbacks.at(-1)?.searchParams.get('code') ?? ''
        const exchangesAfterRestart = await Promise.all([
          client.exchange(oneTimeCode, oneTime.verifier, resource),
          client.exchange(oneTimeCode, oneTime.verifier, resource),
        ])
        expect(exchangesAfterRestart.map(({ status }) => status).sort()).toEqual([200, 400])
      } catch (error) {
        console.error('Recent MCP fixture exchanges', mcpExchanges.slice(-12))
        throw error
      } finally {
        await mcp.close()
      }
    } finally {
      await client.close()
    }
    const personalCloudflare = await context.request.post(
      `${dashboard.origin}/api${personalWorkspacePath}/connections`,
      {
        headers,
        data: {
          ...workspaceConnectionSettings('Personal Cloudflare', cloudflareKey),
          providerName: 'Cloudflare',
          endpoint: 'https://mcp.cloudflare.com/mcp',
        },
      },
    )
    expect(personalCloudflare.status()).toBe(201)
    const { id: personalCloudflareId } = connectionIdSchema
      .strip()
      .parse(await personalCloudflare.json())
    await page.goto(`${dashboard.origin}/connections`)
    const personalRow = page.getByRole('link', { name: /Personal Cloudflare/ })
    const builtInRow = page.getByRole('listitem').filter({ hasText: 'connections.list' })
    await expect(builtInRow).toContainText('Patchbay')
    await expect(builtInRow).toContainText('Built-in')
    const connectionSearch = page.getByRole('textbox', { name: 'Search connections' })
    await connectionSearch.fill('connections.list')
    await expect(builtInRow).toBeVisible()
    await expect(personalRow).toBeHidden()
    await connectionSearch.clear()
    const workspaceFilter = page.getByRole('combobox', { name: 'Filter by workspace' })
    await workspaceFilter.click()
    await page.getByRole('option', { name: 'Personal Workspace', exact: true }).click()
    await expect(builtInRow).toHaveCount(0)
    await workspaceFilter.click()
    await page.getByRole('option', { name: 'All workspaces', exact: true }).click()
    await expect(builtInRow).toBeVisible()
    await expect(personalRow.locator('img')).toBeVisible()
    await expect(personalRow).not.toContainText('No tool grant')
    await personalRow.click()
    const connectionNav = page.getByRole('navigation', { name: 'Connection', exact: true })
    await expect(connectionNav).toBeVisible()
    await connectionNav.getByRole('link', { name: 'Access', exact: true }).click()
    await expect(page).toHaveURL(
      `${dashboard.origin}${personalWorkspacePath}/connections/${personalCloudflareId}/access`,
    )
    await expect(page.getByRole('heading', { name: 'My Clients', exact: true })).toBeVisible()
    await server.stop()
  } finally {
    try {
      await Promise.all([installation.dispose(), ...cleanup.map((close) => close())])
    } finally {
      await database.dispose()
    }
  }
})
