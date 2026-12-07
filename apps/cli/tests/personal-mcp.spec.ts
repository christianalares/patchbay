import { randomBytes, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { openClientAction } from './client-controls.js'
import { controlledClient } from './consumer-client.js'
import { initialize } from './consumer-installation.js'
import { friend, githubFixture, operator } from './github-fixture.js'
import { expect, test } from './installation.js'
import {
  assertToolDenied,
  connectMcp,
  createGrantStudio,
  delegate,
  delegateRetained,
  findOnlyTool,
  findTool,
  joinGrantStudio,
  personalClient,
  personalInstallation,
  selectConsentTool,
} from './personal-mcp-fixture.js'
import { createTlsProxy } from './tls-proxy.js'
import { visitPersonalWorkspace, visitWorkspaceDirectory } from './workspace-navigation.js'

test('a GitHub User delegates access at the canonical MCP resource', async ({
  installation,
  page,
  context,
}) => {
  const origin = installation.url
  const resource = `${origin}/mcp`
  const output = join(installation.directory, 'setup-code')
  const setup = await installation
    .launch(['operator', 'setup', '--data-dir', installation.dataDir, '--output', output])
    .result()
  expect(setup.code, setup.stderr).toBe(0)
  const github = await githubFixture(origin)
  try {
    await github.intercept(context)
    const server = installation.launch(
      [
        'serve',
        '--data-dir',
        installation.dataDir,
        '--port',
        String(installation.port),
        '--origin',
        origin,
        '--dev-consumer-oauth',
      ],
      false,
      undefined,
      github.environment,
    )
    await server.ready()

    const challenge = await fetch(resource)
    expect(challenge.status).toBe(401)
    const metadataUrl = `${origin}/.well-known/oauth-protected-resource/mcp`
    expect(challenge.headers.get('www-authenticate')).toContain(
      `resource_metadata="${metadataUrl}"`,
    )
    const metadata = await fetch(metadataUrl)
    expect(await metadata.json()).toEqual({
      resource,
      authorization_servers: [`${origin}/oauth`],
      bearer_methods_supported: ['header'],
      scopes_supported: ['mcp'],
    })
    const issuer = await fetch(`${origin}/.well-known/oauth-authorization-server/oauth`)
    expect(await issuer.json()).toMatchObject({
      issuer: `${origin}/oauth`,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      code_challenge_methods_supported: ['S256'],
    })
    const sharedHostname = await fetch(`${origin}/oauth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        application_type: 'native',
        redirect_uris: ['http://127.0.0.1:3999/callback'],
        token_endpoint_auth_method: 'none',
      }),
    })
    expect(sharedHostname.status).toBe(400)
    expect(await sharedHostname.json()).toMatchObject({
      error: 'invalid_client_metadata',
    })

    await page.goto(`${origin}/setup`)
    const code = await readFile(output, 'utf8')
    await page.getByLabel('Setup code', { exact: true }).fill(code.trim())
    await page.getByRole('button', { name: 'Continue with GitHub' }).click()
    await page.getByRole('button', { name: 'Confirm Installation Operator' }).click()
    await visitPersonalWorkspace(page)

    expect((await page.request.get(resource)).status()).toBe(401)
    for (const path of ['/mcp/', `/mcp/${randomUUID()}`]) {
      expect((await fetch(origin + path)).status).toBe(404)
    }

    const client = await personalClient(origin)
    try {
      const request = client.authorization(resource)
      for (const overrides of [
        { resource: `${resource}/` },
        { redirect_uri: `${origin}/unregistered` },
        { code_challenge_method: 'plain' },
      ]) {
        const invalid = client.authorization(resource, overrides)
        const response = await fetch(invalid.url, { redirect: 'manual' })
        expect(response.status).toBe(400)
        expect(response.headers.get('location')).toBeNull()
      }
      await page.emulateMedia({ colorScheme: 'light' })
      await page.evaluate(() => localStorage.setItem('patchbay-theme', 'dark'))
      await page.route('**/assets/consumer.js', (route) => route.abort())
      await page.goto(request.url)
      await expect(page.locator('html')).toHaveClass(/dark/)
      await page.unroute('**/assets/consumer.js')
      await page.reload()
      await expect(page.getByRole('heading', { name: 'Personal Workspace tools' })).toBeVisible()
      await expect(
        page.getByText('No Personal Workspace tools are available to select.'),
      ).toBeVisible()
      await expect(page.getByText(/365 days/)).toHaveCount(0)
      await expect(page.getByRole('combobox', { name: 'Color theme' })).toHaveCount(0)
      const boot = await page.locator('#consumer-data').textContent()
      const { nonce } = JSON.parse(boot ?? '{}')
      const approve = `${page.url()}/approve`
      const headers = {
        Origin: origin,
        'Content-Type': 'application/json',
        'X-Patchbay-Request': '1',
      }
      const wrongOrigin = await page.request.post(approve, {
        headers: { ...headers, Origin: 'http://untrusted.example' },
        data: { nonce, toolChoices: {} },
      })
      expect(wrongOrigin.status()).toBe(403)
      const wrongNonce = await page.request.post(approve, {
        headers,
        data: { nonce: 'invalid', toolChoices: {} },
      })
      expect(wrongNonce.status()).toBe(403)
      const wrongBrowser = await fetch(approve, {
        method: 'POST',
        headers,
        body: JSON.stringify({ nonce, toolChoices: {} }),
      })
      expect(wrongBrowser.ok).toBe(false)
      expect(client.callbacks).toHaveLength(0)
      await page.getByRole('button', { name: 'Authorize client', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Client callback received' })).toBeVisible()
      const callback = client.callbacks.at(-1)
      expect(callback?.searchParams.get('state')).toBe(request.state)
      expect(callback?.searchParams.get('iss')).toBe(`${origin}/oauth`)
      expect(client.callbackCookies).toEqual([undefined])
      const incorrectVerifier = await client.exchange(
        callback?.searchParams.get('code') ?? '',
        randomBytes(32).toString('base64url'),
        resource,
      )
      expect(incorrectVerifier.status).toBe(400)
      expect(await incorrectVerifier.json()).toMatchObject({
        error: 'invalid_grant',
      })
      const exchange = await client.exchange(
        callback?.searchParams.get('code') ?? '',
        request.verifier,
        resource,
      )
      expect(exchange.status).toBe(200)
      const tokens = await exchange.json()
      expect(tokens.id_token).toBeUndefined()
      expect(tokens.refresh_token).toBeTruthy()
      expect((await initialize(resource, tokens.access_token)).status).toBe(200)
      const accessOnly = await controlledClient(
        origin,
        'Access-only client',
        'none',
        false,
        'mcp',
        fetch,
        'localhost',
      )
      try {
        await delegate(page, accessOnly, resource)
        await page.goto(`${origin}/clients`)
        const row = page.getByRole('row').filter({ hasText: 'Access-only client' })
        await expect(row.getByText('Up to 5 min', { exact: true })).toBeVisible()
      } finally {
        await accessOnly.close()
      }
      await page.goto(client.authorization(resource).url)
      await expect(
        page.getByRole('button', { name: 'Authorize client', exact: true }),
      ).toBeVisible()
      const staleBoot = await page.locator('#consumer-data').textContent()
      const staleApproval = `${page.url()}/approve`
      const signedOut = await page.request.post(`${origin}/api/identity/logout`, {
        headers,
        data: {},
      })
      expect(signedOut.status()).toBe(200)
      const denied = await page.request.post(staleApproval, {
        headers,
        data: { nonce: JSON.parse(staleBoot ?? '{}').nonce, toolChoices: {} },
      })
      expect(denied.status()).toBe(403)
      expect(client.callbacks).toHaveLength(1)
      await page.reload()
      await expect(
        page.getByRole('heading', { name: 'Restart client authorization' }),
      ).toBeVisible()
      await expect(page.getByRole('button', { name: 'Sign in with GitHub' })).toHaveCount(0)
      await page.getByRole('button', { name: 'Cancel authorization' }).click()
      await expect(page.getByRole('heading', { name: 'Client callback received' })).toBeVisible()
      expect(client.callbacks.at(-1)?.searchParams.get('error')).toBe('access_denied')
      expect(client.callbacks.at(-1)?.searchParams.has('code')).toBe(false)
      expect((await initialize(resource, tokens.access_token)).status).toBe(200)
    } finally {
      await client.close()
    }
  } finally {
    await github.close()
  }
})

test("a delegated client only discovers and calls the current User's Personal tools", async ({
  installation,
  page,
  browser,
}) => {
  test.setTimeout(60_000)
  const origin = installation.url
  const resource = `${origin}/mcp`
  const app = await personalInstallation(installation)
  const outsiderContext = await browser.newContext()
  const first = await personalClient(origin, 'Fixture Laptop')
  const second = await personalClient(origin, 'Fixture Tablet')
  try {
    await app.claim(page)
    const personal = new URL(page.url()).pathname
    const own = await app.connect(page, personal, 'Operator MCP', 'operator-mcp-canary')
    await app.probe(page, own)
    await visitWorkspaceDirectory(page)
    await page.getByRole('link', { name: 'Create Shared Workspace' }).click()
    await page.getByLabel('Workspace name').fill('Fixture Studio')
    await page.getByRole('button', { name: 'Create Shared Workspace' }).click()
    await expect(page.getByRole('heading', { name: 'Fixture Studio' })).toBeVisible()
    const shared = await app.connect(
      page,
      new URL(page.url()).pathname,
      'Shared MCP',
      'shared-mcp-canary',
    )
    app.github.select(friend)
    await app.github.intercept(outsiderContext)
    const outsider = await outsiderContext.newPage()
    await outsider.goto(`${origin}/login`)
    await outsider.getByRole('button', { name: 'Continue with GitHub' }).click()
    await visitPersonalWorkspace(outsider)
    const other = await app.connect(
      outsider,
      new URL(outsider.url()).pathname,
      'Friend MCP',
      'friend-mcp-canary',
    )
    await app.probe(outsider, other)
    const otherToken = await delegate(outsider, second, resource, false, (consent) => {
      return selectConsentTool(consent, 'Friend MCP', 'search')
    })
    const token = await delegate(page, first, resource, false, (consent) => {
      return selectConsentTool(consent, 'Operator MCP', 'search')
    })
    const mcp = await connectMcp(resource, token.access_token)
    const otherMcp = await connectMcp(resource, otherToken.access_token)
    try {
      expect((await mcp.listTools()).tools.map(({ name }) => name)).toEqual([
        'patchbay.call',
        'patchbay.describe',
        'patchbay.search',
      ])
      app.upstream.calls.length = 0
      const builtIn = await mcp.callTool({
        name: 'patchbay.search',
        arguments: { kind: 'built-in-tools' },
      })
      expect(builtIn.structuredContent).toMatchObject({
        items: [
          { toolName: 'skills.get' },
          { toolName: 'connections.list' },
          { toolName: 'skills.list' },
        ],
      })
      expect(app.upstream.calls).toEqual([])
      const item = await findOnlyTool(mcp, own)
      expect(app.upstream.calls.length).toBeGreaterThan(0)
      expect(
        app.upstream.calls.every(
          ({ authorization }) => authorization === 'Bearer operator-mcp-canary',
        ),
      ).toBe(true)
      const otherItem = await findOnlyTool(otherMcp, other)
      const described = await mcp.callTool({
        name: 'patchbay.describe',
        arguments: {
          connectionId: item.connectionId,
          toolId: item.toolId,
        },
      })
      expect(described.structuredContent).toMatchObject({
        inputSchema: { required: ['query'] },
      })
      const result = await mcp.callTool({
        name: 'patchbay.call',
        arguments: {
          ...item,
          arguments: { query: 'invoice' },
        },
      })
      expect(result.content).toEqual([{ type: 'text', text: 'Selected account result' }])
      expect(app.upstream.calls.filter(({ method }) => method === 'tools/call')).toMatchObject([
        {
          authorization: 'Bearer operator-mcp-canary',
          cookie: undefined,
          arguments: { query: 'invoice' },
        },
      ])
      app.upstream.calls.length = 0
      for (const target of [
        otherItem,
        { ...item, connectionId: randomUUID() },
        { ...item, toolId: randomUUID() },
        { ...item, toolId: otherItem.toolId },
      ]) {
        await expect(
          mcp.callTool({
            name: 'patchbay.call',
            arguments: {
              ...target,
              arguments: { query: 'denied' },
            },
          }),
        ).rejects.toMatchObject({ data: { code: 'TOOL_UNAVAILABLE' } })
        await expect(
          mcp.callTool({
            name: 'patchbay.describe',
            arguments: {
              connectionId: target.connectionId,
              toolId: target.toolId,
            },
          }),
        ).rejects.toMatchObject({ data: { code: 'TOOL_UNAVAILABLE' } })
      }
      for (const { connectionId } of [other, shared]) {
        await expect(
          mcp.callTool({
            name: 'patchbay.search',
            arguments: {
              connectionId,
            },
          }),
        ).rejects.toMatchObject({ data: { code: 'TOOL_UNAVAILABLE' } })
      }
      expect(app.upstream.calls).toEqual([])

      const removed = await page.request.delete(own.url, {
        headers: app.headers,
        data: { revision: own.revision },
      })
      expect(removed.status()).toBe(200)
      await expect(
        mcp.callTool({
          name: 'patchbay.call',
          arguments: {
            ...item,
            arguments: { query: 'removed' },
          },
        }),
      ).rejects.toMatchObject({ data: { code: 'TOOL_UNAVAILABLE' } })
      expect(
        (await mcp.callTool({ name: 'patchbay.search', arguments: {} })).structuredContent,
      ).toMatchObject({ items: [] })
      expect(app.upstream.calls).toEqual([])
    } finally {
      await mcp.close()
      await otherMcp.close()
    }
  } finally {
    await first.close()
    await second.close()
    await outsiderContext.close()
    await app.close()
  }
})

test('a current member gains Shared tools on the same MCP authorization', async ({
  installation,
  page,
  browser,
}) => {
  test.setTimeout(90_000)
  const { url: origin } = installation
  const resource = `${origin}/mcp`
  const app = await personalInstallation(installation)
  const friendContext = await browser.newContext()
  const ordinaryContext = await browser.newContext()
  const ordinaryAccount = {
    id: 789,
    login: 'ordinary',
    email: 'ordinary@example.test',
  }
  const client = await personalClient(origin)
  const ordinaryClient = await personalClient(origin, 'Ordinary Member client')
  try {
    await app.claim(page)
    const operatorPersonal = new URL(page.url()).pathname
    const foreign = await app.connect(page, operatorPersonal, 'Operator only', 'private-canary')
    const studio = await createGrantStudio(page)
    const shared = await app.connect(page, studio, 'Shared MCP', 'studio-canary')
    const details = `${origin}${studio}/connections/${shared.connectionId}`
    app.upstream.controls.scopedTools = {
      'Bearer studio-canary': [
        {
          name: 'search',
          inputSchema: {
            type: 'object',
            properties: { query: { type: 'string' } },
            required: ['query'],
          },
        },
        { name: 'send', inputSchema: { type: 'object' } },
      ],
    }

    const member = await friendContext.newPage()
    app.github.select(friend)
    await app.github.intercept(friendContext)
    const tokens = await delegateRetained(member, client, resource, installation.dataDir, true)
    await member.goto(`${origin}/workspaces`)
    await visitPersonalWorkspace(member)
    const own = await app.connect(
      member,
      new URL(member.url()).pathname,
      'Shared MCP',
      'friend-canary',
    )
    let mcp = await connectMcp(resource, tokens.access_token)
    try {
      await findOnlyTool(mcp, own)
      app.upstream.calls.length = 0
      await expect(
        mcp.callTool({
          name: 'patchbay.search',
          arguments: { connectionId: shared.connectionId },
        }),
      ).rejects.toMatchObject({ data: { code: 'TOOL_UNAVAILABLE' } })
      expect(app.upstream.calls).toEqual([])
      await joinGrantStudio(
        page,
        member,
        app.github,
        friend,
        'Workspace Admin',
        `${origin}${studio}`,
      )
      await findOnlyTool(mcp, own)

      const ordinary = await ordinaryContext.newPage()
      await app.github.intercept(ordinaryContext)
      await joinGrantStudio(
        member,
        ordinary,
        app.github,
        ordinaryAccount,
        'Workspace Member',
        `${origin}${studio}`,
      )
      await ordinary.goto(details)
      await expect(ordinary.getByRole('heading', { name: 'Shared MCP' })).toBeVisible()
      await expect(ordinary.getByRole('link', { name: 'Access', exact: true })).toHaveCount(0)
      await ordinary.goto(`${details}/access`)
      await expect(ordinary.getByRole('alert')).toContainText('Workspace Owners and Admins')
      await expect(ordinary.getByRole('table', { name: 'Member Connection Grants' })).toHaveCount(0)
      await visitWorkspaceDirectory(ordinary)
      const ordinaryPersonal = await ordinary
        .getByRole('link', { name: 'Personal Workspace (Personal)' })
        .getAttribute('href')
      expect(ordinaryPersonal).toMatch(/^\/workspaces\/[0-9a-f-]{36}$/)

      await page.goto(details)
      const access = page.getByRole('link', { name: 'Access', exact: true })
      await expect(access).toBeVisible()
      await access.click()
      const row = page.getByRole('row').filter({ hasText: friend.email })
      await expect(row).toBeVisible()
      await expect(page.getByRole('row').filter({ hasText: operator.email })).toContainText(
        'No grant',
      )
      await row.getByRole('button', { name: 'Edit grant' }).click()
      await page.getByRole('radio', { name: 'All tools', exact: true }).check()
      const saveRequest = page.waitForRequest(
        (request) => request.method() === 'POST' && request.url().includes('/_serverFn/'),
      )
      await page.getByRole('button', { name: 'Save grant' }).click()
      await expect(row.getByText('All tools', { exact: true })).toBeVisible()
      const saved = await saveRequest
      const savedBody = saved.postData() ?? ''
      expect(savedBody).toContain(shared.connectionId)
      const operatorPersonalId = operatorPersonal.split('/').at(-1) ?? ''
      const ordinaryPersonalId = ordinaryPersonal?.split('/').at(-1) ?? ''
      expect(savedBody).toContain(operatorPersonalId)
      const headers = { ...app.headers, 'X-TSR-ServerFn': 'true' }
      const forbidden = await ordinary.request.post(saved.url(), {
        headers,
        data: savedBody.replace(operatorPersonalId, ordinaryPersonalId),
      })
      expect(forbidden.status()).toBe(403)
      expect(await forbidden.text()).toContain('FORBIDDEN')
      const foreignWrite = await page.request.post(saved.url(), {
        headers,
        data: savedBody.replace(shared.connectionId, foreign.connectionId),
      })
      expect(foreignWrite.status()).toBe(409)

      app.upstream.calls.length = 0
      const found = await mcp.callTool({
        name: 'patchbay.search',
        arguments: {},
      })
      expect(found.structuredContent).toMatchObject({
        items: expect.arrayContaining([
          expect.objectContaining({
            connectionId: own.connectionId,
            connectionName: 'Shared MCP',
            workspaceName: 'Personal Workspace',
            toolName: 'search',
          }),
          expect.objectContaining({
            connectionId: shared.connectionId,
            connectionName: 'Shared MCP',
            workspaceName: 'Grant Studio',
            toolName: 'search',
          }),
        ]),
      })
      const target = await findTool(mcp, shared.connectionId, 'search')
      const result = await mcp.callTool({
        name: 'patchbay.call',
        arguments: { ...target, arguments: { query: 'shared' } },
      })
      expect(result.content).toEqual([{ type: 'text', text: 'Selected account result' }])
      expect(app.upstream.calls.filter(({ method }) => method === 'tools/call')).toMatchObject([
        {
          authorization: 'Bearer studio-canary',
          arguments: { query: 'shared' },
        },
      ])

      const write = await findTool(mcp, shared.connectionId, 'send')
      const { definitionFingerprint: _fingerprint, ...lookup } = target
      const description = await mcp.callTool({
        name: 'patchbay.describe',
        arguments: lookup,
      })
      expect(description.structuredContent).toMatchObject({
        workspaceName: 'Grant Studio',
        inputSchema: { required: ['query'] },
      })

      await member.goto(`${details}/access`)
      const ownRow = member.getByRole('row').filter({ hasText: friend.email })
      await expect(ownRow.getByText('All tools', { exact: true })).toBeVisible()
      await ownRow.getByRole('button', { name: 'Edit grant' }).click()
      await member.getByRole('radio', { name: 'Selected tools', exact: true }).check()
      await member.getByRole('checkbox', { name: 'send', exact: true }).check()
      await member.getByRole('button', { name: 'Save grant' }).click()
      await expect(ownRow.getByText('Selected tools', { exact: true })).toBeVisible()

      app.upstream.calls.length = 0
      await assertToolDenied(mcp, target)
      await assertToolDenied(mcp, { ...write, toolId: randomUUID() })
      await assertToolDenied(mcp, {
        ...write,
        connectionId: foreign.connectionId,
      })
      expect(app.upstream.calls).toEqual([])
      expect(await findTool(mcp, shared.connectionId, 'send')).toEqual(write)
      const selected = await mcp.callTool({
        name: 'patchbay.search',
        arguments: { connectionId: shared.connectionId },
      })
      expect(selected.structuredContent).toMatchObject({
        items: [{ toolName: 'send' }],
      })
      const selectedCall = await mcp.callTool({
        name: 'patchbay.call',
        arguments: { ...write, arguments: {} },
      })
      expect(selectedCall.content).toEqual([{ type: 'text', text: 'Selected account result' }])
      expect(app.upstream.calls.filter(({ method }) => method === 'tools/call')).toMatchObject([
        { authorization: 'Bearer studio-canary', toolName: 'send' },
      ])

      await mcp.close()
      await app.restart()
      mcp = await connectMcp(resource, tokens.access_token)
      expect(await findTool(mcp, shared.connectionId, 'send')).toEqual(write)
      await member.reload()
      await expect(ownRow.getByText('Selected tools', { exact: true })).toBeVisible()
      await ownRow.getByRole('button', { name: 'Edit grant' }).click()
      const removeGrant = member.getByRole('button', { name: 'Remove grant' })
      await expect(removeGrant).toBeEnabled()
      app.upstream.calls.length = 0
      // Stop adapter preparation after policy and arguments have been checked.
      app.upstream.controls.holdDiscoverNumber = 2
      const pending = mcp
        .callTool({
          name: 'patchbay.call',
          arguments: { ...write, arguments: {} },
        })
        .then(
          (result) => ({ result }),
          (error: unknown) => ({ error }),
        )
      await expect
        .poll(() => app.upstream.calls.filter(({ method }) => method === 'server/discover').length)
        .toBe(2)
      await removeGrant.click()
      await expect(ownRow.getByText('No grant', { exact: true })).toBeVisible()
      app.upstream.release()
      delete app.upstream.controls.holdDiscoverNumber
      expect(await pending).toMatchObject({
        error: { data: { code: 'TOOL_UNAVAILABLE' } },
      })
      expect(app.upstream.calls.filter(({ method }) => method === 'tools/call')).toEqual([])
      app.upstream.calls.length = 0
      await assertToolDenied(mcp, write)
      await expect(
        mcp.callTool({
          name: 'patchbay.search',
          arguments: { connectionId: shared.connectionId },
        }),
      ).rejects.toMatchObject({ data: { code: 'TOOL_UNAVAILABLE' } })
      expect(app.upstream.calls).toEqual([])
      await findOnlyTool(mcp, own)

      const ordinaryRow = member.getByRole('row').filter({ hasText: ordinaryAccount.email })
      await ordinaryRow.getByRole('button', { name: 'Edit grant' }).click()
      await member.getByRole('radio', { name: 'All tools', exact: true }).check()
      await member.getByRole('button', { name: 'Save grant' }).click()
      await expect(ordinaryRow.getByText('All tools', { exact: true })).toBeVisible()
      const ordinaryTokens = await delegateRetained(
        ordinary,
        ordinaryClient,
        resource,
        installation.dataDir,
      )
      const ordinaryMcp = await connectMcp(resource, ordinaryTokens.access_token)
      try {
        expect(await findTool(ordinaryMcp, shared.connectionId, 'send')).toEqual(write)
        await page.reload()
        const ownerRow = page.getByRole('row').filter({ hasText: ordinaryAccount.email })
        await expect(ownerRow.getByText('All tools', { exact: true })).toBeVisible()
        await ownerRow.getByRole('button', { name: 'Edit grant' }).click()
        const ownerRemove = page.getByRole('button', { name: 'Remove grant' })
        await expect(ownerRemove).toBeEnabled()
        app.upstream.calls.length = 0
        app.upstream.controls.holdList = true
        const discovering = ordinaryMcp
          .callTool({
            name: 'patchbay.search',
            arguments: { connectionId: shared.connectionId },
          })
          .then(
            (result) => ({ result }),
            (error: unknown) => ({ error }),
          )
        await expect
          .poll(() => app.upstream.calls.some(({ method }) => method === 'tools/list'))
          .toBe(true)
        await ownerRemove.click()
        await expect(ownerRow.getByText('No grant', { exact: true })).toBeVisible()
        app.upstream.controls.holdList = false
        app.upstream.release()
        expect(await discovering).toMatchObject({
          error: { data: { code: 'TOOL_UNAVAILABLE' } },
        })
      } finally {
        app.upstream.controls.holdList = false
        app.upstream.release()
        await ordinaryMcp.close()
      }
    } finally {
      app.upstream.release()
      await mcp.close()
    }
  } finally {
    await client.close()
    await ordinaryClient.close()
    await friendContext.close()
    await ordinaryContext.close()
    await app.close()
  }
})

test('Shared search drops an earlier Connection grant while a later upstream is held', async ({
  installation,
  page,
}) => {
  test.setTimeout(60_000)
  const { url: origin } = installation
  const resource = `${origin}/mcp`
  const app = await personalInstallation(installation)
  const client = await personalClient(origin)
  try {
    await app.claim(page)
    const studio = await createGrantStudio(page)
    const targets = new Map<string, { connectionId: string; access: string }>()
    const row = page.getByRole('row').filter({ hasText: operator.email })
    for (const name of ['First', 'Second']) {
      const { connectionId } = await app.connect(page, studio, name, `${name}-canary`)
      const access = `${origin}${studio}/connections/${connectionId}/access`
      targets.set(`Bearer ${name}-canary`, { connectionId, access })
      await page.goto(access)
      await row.getByRole('button', { name: 'Edit grant' }).click()
      await page.getByRole('radio', { name: 'All tools', exact: true }).check()
      await page.getByRole('button', { name: 'Save grant' }).click()
      await expect(row.getByText('All tools', { exact: true })).toBeVisible()
    }

    const tokens = await delegateRetained(page, client, resource, installation.dataDir)
    const mcp = await connectMcp(resource, tokens.access_token)
    try {
      const firstPage = await mcp.callTool({
        name: 'patchbay.search',
        arguments: { limit: 1 },
      })
      const content = firstPage.structuredContent

      if (
        !content ||
        typeof content !== 'object' ||
        !('nextCursor' in content) ||
        typeof content.nextCursor !== 'string'
      ) {
        throw new Error('Expected a cursor for two granted Connections.')
      }

      const cursor = content.nextCursor

      app.upstream.calls.length = 0
      app.upstream.controls.holdDiscoverNumber = 2
      const discovering = mcp.callTool({ name: 'patchbay.search', arguments: {} }).then(
        (result) => ({ result }),
        (error: unknown) => ({ error }),
      )
      await expect
        .poll(() => app.upstream.calls.filter(({ method }) => method === 'server/discover').length)
        .toBe(2)
      const earlier = app.upstream.calls.filter(({ method }) => method === 'tools/list')
      expect(earlier).toHaveLength(1)
      const earlierCredential = earlier[0]?.authorization ?? ''
      const revoked = targets.get(earlierCredential)
      targets.delete(earlierCredential)
      const retained = [...targets.values()][0]

      if (!revoked || !retained) {
        throw new Error('Expected the earlier eligible Connection to have completed discovery.')
      }

      await page.goto(revoked.access)
      await row.getByRole('button', { name: 'Edit grant' }).click()
      await page.getByRole('button', { name: 'Remove grant' }).click()
      await expect(row.getByText('No grant', { exact: true })).toBeVisible()

      delete app.upstream.controls.holdDiscoverNumber
      app.upstream.release()
      expect(await discovering).toMatchObject({
        result: {
          structuredContent: {
            items: [{ connectionId: retained.connectionId }],
          },
        },
      })
      await expect(
        mcp.callTool({
          name: 'patchbay.search',
          arguments: { limit: 1, cursor },
        }),
      ).rejects.toMatchObject({ data: { code: 'SEARCH_CHANGED' } })
    } finally {
      app.upstream.release()
      await mcp.close()
    }
  } finally {
    await client.close()
    await app.close()
  }
})

test('Read-only Shared grants follow the reviewed tool definition', async ({
  installation,
  page,
}) => {
  test.setTimeout(60_000)
  const { url: origin } = installation
  const resource = `${origin}/mcp`
  const app = await personalInstallation(installation)
  const client = await personalClient(origin)
  try {
    await app.claim(page)
    const studio = await createGrantStudio(page)
    const connection = await app.connect(page, studio, 'Read-only MCP', 'reader-canary')
    const details = `${origin}${studio}/connections/${connection.connectionId}`
    const tokens = await delegateRetained(page, client, resource, installation.dataDir)
    const mcp = await connectMcp(resource, tokens.access_token)
    try {
      await page.goto(details)
      await page.getByRole('button', { name: 'Refresh tools' }).click()
      await expect(page.getByRole('status')).toContainText('Tools refreshed')
      await page.getByRole('link', { name: 'Access', exact: true }).click()
      const row = page.getByRole('row').filter({ hasText: operator.email })
      await row.getByRole('button', { name: 'Edit grant' }).click()
      await page.getByRole('radio', { name: 'Read-only', exact: true }).check()
      await page.getByRole('button', { name: 'Save grant' }).click()
      await expect(row.getByText('Read-only', { exact: true })).toBeVisible()
      app.upstream.calls.length = 0
      const empty = await mcp.callTool({
        name: 'patchbay.search',
        arguments: { connectionId: connection.connectionId },
      })
      expect(empty.structuredContent).toEqual({ items: [] })
      expect(app.upstream.calls).toEqual([])

      await page.getByRole('link', { name: 'Tools', exact: true }).click()
      const review = page.getByRole('link', { name: 'Review search' })
      await expect(review).toBeVisible()
      await review.click()
      await page.getByRole('combobox', { name: 'Reviewed effect' }).click()
      await page.getByRole('option', { name: 'Read-only', exact: true }).click()
      await page.getByRole('button', { name: 'Save classification' }).click()
      await expect(
        page.locator('[data-slot=badge]').getByText('Read-only', { exact: true }),
      ).toBeVisible()
      const target = await findOnlyTool(mcp, connection)
      const reviewed = await mcp.callTool({
        name: 'patchbay.describe',
        arguments: { connectionId: target.connectionId, toolId: target.toolId },
      })
      expect(reviewed.structuredContent).toMatchObject({
        classification: { value: 'read-only', provenance: 'workspace-review' },
      })
      const allowed = await mcp.callTool({
        name: 'patchbay.call',
        arguments: { ...target, arguments: { query: 'reviewed' } },
      })
      expect(allowed.content).toEqual([{ type: 'text', text: 'Selected account result' }])

      app.upstream.calls.length = 0
      app.upstream.controls.tools = [
        {
          name: 'search',
          description: 'Changed definition',
          inputSchema: { type: 'object' },
        },
      ]
      await expect(
        mcp.callTool({
          name: 'patchbay.call',
          arguments: { ...target, arguments: {} },
        }),
      ).rejects.toMatchObject({ data: { code: 'TOOL_UNAVAILABLE' } })
      expect(app.upstream.calls.filter(({ method }) => method === 'tools/call')).toEqual([])
      app.upstream.calls.length = 0
      await expect(
        mcp.callTool({
          name: 'patchbay.call',
          arguments: { ...target, arguments: {} },
        }),
      ).rejects.toMatchObject({ data: { code: 'TOOL_UNAVAILABLE' } })
      expect(app.upstream.calls).toEqual([])

      await page.goto(`${details}/access`)
      const save = page.getByRole('button', { name: 'Save grant' })
      const edit = row.getByRole('button', { name: 'Edit grant' })
      await edit.click()
      await page.getByRole('radio', { name: 'All tools', exact: true }).check()
      await save.click()
      await expect(row.getByText('All tools', { exact: true })).toBeVisible()
      const search = () => {
        return mcp.callTool({
          name: 'patchbay.search',
          arguments: { connectionId: connection.connectionId },
        })
      }
      app.upstream.controls.mode = 'unauthorized'
      await expect(search()).rejects.toMatchObject({
        data: { code: 'CONNECTION_REAUTH_REQUIRED' },
      })
      app.upstream.controls.mode = 'normal'
      app.upstream.calls.length = 0
      await expect(search()).rejects.toMatchObject({
        data: { code: 'CONNECTION_REAUTH_REQUIRED' },
      })
      expect(app.upstream.calls).toEqual([])

      await edit.click()
      await page.getByRole('radio', { name: 'Read-only', exact: true }).check()
      await save.click()
      await expect(row.getByText('Read-only', { exact: true })).toBeVisible()
      expect((await search()).structuredContent).toEqual({ items: [] })
      expect(
        (await mcp.callTool({ name: 'patchbay.search', arguments: {} })).structuredContent,
      ).toEqual({ items: [] })
      expect(app.upstream.calls).toEqual([])
    } finally {
      await mcp.close()
    }
  } finally {
    await client.close()
    await app.close()
  }
})

test('Shared grant mode changes preserve saved selections and let managers remove unavailable approvals', async ({
  installation,
  page,
}) => {
  const app = await personalInstallation(installation)
  try {
    await app.claim(page)
    const studio = await createGrantStudio(page)
    const connection = await app.connect(page, studio, 'Selection MCP', 'selection-canary')
    const details = `${installation.url}${studio}/connections/${connection.connectionId}`
    const sendTool = { name: 'send', inputSchema: { type: 'object' } }
    app.upstream.controls.tools = [{ name: 'search', inputSchema: { type: 'object' } }, sendTool]
    const observeTools = async () => {
      await page.goto(details)
      await page.getByRole('button', { name: 'Refresh tools' }).click()
      await expect(page.getByRole('status')).toContainText('Tools refreshed')
      await page.getByRole('link', { name: 'Access', exact: true }).click()
    }

    await observeTools()
    const row = page.getByRole('row').filter({ hasText: operator.email })
    const edit = row.getByRole('button', { name: 'Edit grant' })
    const save = page.getByRole('button', { name: 'Save grant' })
    const search = page.getByRole('checkbox', { name: 'search', exact: true })
    const send = page.getByRole('checkbox', { name: 'send', exact: true })
    const selected = page.getByRole('radio', {
      name: 'Selected tools',
      exact: true,
    })
    await edit.click()
    await selected.check()
    await search.check()
    await save.click()
    await expect(save).toHaveCount(0)

    for (const mode of ['All tools', 'Read-only']) {
      await edit.click()
      await search.uncheck()
      await send.check()
      const otherMode = page.getByRole('radio', { name: mode, exact: true })
      await otherMode.check()
      await expect(send).toHaveCount(0)
      await selected.check()
      await expect(send).toBeChecked()
      await expect(search).not.toBeChecked()
      await otherMode.check()
      await save.click()
      await expect(row.getByText(mode, { exact: true })).toBeVisible()

      await edit.click()
      await selected.check()
      await expect(search).toBeChecked()
      await expect(send).not.toBeChecked()
      await save.click()
      await expect(save).toHaveCount(0)
    }

    app.upstream.controls.tools = [sendTool]
    await observeTools()
    await edit.click()
    await expect(search).toBeDisabled()
    await expect(search).toHaveAccessibleDescription(/Unavailable.*Previous selection invalidated/)
    await page.getByRole('button', { name: 'Remove saved selection for search' }).click()
    await save.click()
    await expect(save).toHaveCount(0)
    await edit.click()
    await expect(search).toHaveAccessibleDescription('Unavailable')
    await expect(
      page.getByRole('button', { name: 'Remove saved selection for search' }),
    ).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('Clients revokes one authorization and the other refreshes after restart', async ({
  installation,
  page,
  browser,
}) => {
  test.setTimeout(60_000)
  const origin = installation.url
  const resource = `${origin}/mcp`
  const app = await personalInstallation(installation)
  const outsiderContext = await browser.newContext()
  const first = await personalClient(origin, 'Fixture Laptop')
  const second = await personalClient(origin, 'Fixture Tablet')
  try {
    await app.claim(page)
    const own = await app.connect(
      page,
      new URL(page.url()).pathname,
      'Restart MCP',
      'restart-mcp-canary',
    )
    await app.probe(page, own)
    const chooseRestartTool = () => selectConsentTool(page, 'Restart MCP', 'search')
    const laptop = await delegate(page, first, resource, false, chooseRestartTool)
    const tablet = await delegate(page, second, resource, false, chooseRestartTool)
    const mcp = await connectMcp(resource, laptop.access_token)
    try {
      const cached = await findOnlyTool(mcp, own)
      await page.goto(`${origin}/workspaces`)
      await page.getByRole('link', { name: 'Clients', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Clients', exact: true })).toBeVisible()
      await expect(page.getByRole('table', { name: 'Client authorizations' })).toBeVisible()
      const laptopRow = page.getByRole('row').filter({ hasText: 'Fixture Laptop' })
      const tabletRow = page.getByRole('row').filter({ hasText: 'Fixture Tablet' })
      await expect(laptopRow.getByText('Authorized', { exact: true })).toBeVisible()
      await expect(tabletRow.getByText('Authorized', { exact: true })).toBeVisible()
      await expect(page.getByText(resource, { exact: true })).toBeVisible()
      await expect(page.getByRole('columnheader', { name: /Expires by/ })).toBeVisible()
      const expiry = laptopRow.locator('time').last()
      const deadline = await expiry.getAttribute('datetime')
      expect(deadline).toBeTruthy()
      await page.clock.setFixedTime(new Date(Date.parse(deadline ?? '') - 6 * 86_400_000))
      await page.reload()
      await expect(laptopRow.getByText('In 6 days', { exact: true })).toBeVisible()
      await page.clock.setFixedTime(new Date())

      await openClientAction(page, 'Fixture Laptop', 'Revoke')
      const confirmation = page.getByRole('alertdialog')
      const cancel = confirmation.getByRole('button', { name: 'Cancel' })
      await expect(cancel).toBeFocused()
      await cancel.click()
      await expect(confirmation).toHaveCount(0)
      await expect(laptopRow.getByText('Authorized', { exact: true })).toBeVisible()
      expect((await initialize(resource, laptop.access_token)).status).toBe(200)

      app.github.select(friend)
      await app.github.intercept(outsiderContext)
      const outsider = await outsiderContext.newPage()
      await outsider.goto(`${origin}/login`)
      await outsider.getByRole('button', { name: 'Continue with GitHub' }).click()
      await visitPersonalWorkspace(outsider)
      await outsider.getByRole('link', { name: 'Clients', exact: true }).click()
      await expect(outsider.getByText('No client authorizations yet')).toBeVisible()
      await expect(outsider.getByText('Fixture Laptop')).toHaveCount(0)

      app.upstream.calls.length = 0
      app.upstream.controls.holdList = true
      const pending = mcp
        .callTool({
          name: 'patchbay.call',
          arguments: {
            ...cached,
            arguments: { query: 'awaiting revocation' },
          },
        })
        .then(
          (value) => ({ value }),
          (error: unknown) => ({ error }),
        )
      await expect
        .poll(() => app.upstream.calls.some(({ method }) => method === 'tools/list'))
        .toBe(true)

      let unauthorizedRevocation: number | undefined
      let bearerRevocation: number | undefined
      await page.route('**/_serverFn/**', async (route) => {
        if (route.request().method() === 'POST') {
          const request = route.request()
          const forwardedHeaders = {
            ...app.headers,
            'X-TSR-ServerFn': 'true',
          }
          const body = request.postData() ?? ''
          const foreign = await outsider.request.post(request.url(), {
            headers: forwardedHeaders,
            data: body,
          })
          unauthorizedRevocation = foreign.status()
          const bearerOnly = await page.request.post(request.url(), {
            headers: {
              ...forwardedHeaders,
              Authorization: `Bearer ${laptop.access_token}`,
            },
            data: body,
          })
          bearerRevocation = bearerOnly.status()
        }
        await route.continue()
      })
      await openClientAction(page, 'Fixture Laptop', 'Revoke')
      await page.getByRole('button', { name: 'Confirm revocation' }).click()
      const revokedBadge = laptopRow.getByText('Revoked', { exact: true })
      await expect(revokedBadge).toBeVisible()
      await expect(revokedBadge).toHaveClass(/text-destructive/)
      await page.unroute('**/_serverFn/**')
      expect(unauthorizedRevocation).toBe(409)
      expect(bearerRevocation).toBe(403)
      await expect(tabletRow.getByText('Authorized', { exact: true })).toBeVisible()
      app.upstream.controls.holdList = false
      app.upstream.release()
      expect(await pending).toMatchObject({
        error: { data: { code: 'TOOL_UNAVAILABLE' } },
      })
      expect(app.upstream.calls.filter(({ method }) => method === 'tools/call')).toEqual([])
      app.upstream.calls.length = 0
      await expect(mcp.callTool({ name: 'patchbay.search', arguments: {} })).rejects.toThrow()
      expect(app.upstream.calls).toEqual([])
      expect((await first.refresh(laptop.refresh_token, resource)).status).toBe(400)

      await laptopRow.getByRole('button', { name: 'Actions for Fixture Laptop' }).click()
      const deleteMenu = page.getByRole('menu')
      await expect(deleteMenu.getByRole('menuitem')).toHaveCount(1)
      await deleteMenu.getByRole('menuitem', { name: 'Delete', exact: true }).click()
      await confirmation.getByRole('button', { name: 'Cancel' }).click()
      await expect(revokedBadge).toBeVisible()
      await openClientAction(page, 'Fixture Laptop', 'Delete')
      await confirmation.getByRole('button', { name: 'Delete client entry' }).click()
      await expect(laptopRow).toHaveCount(0)

      await app.restart()
      expect((await initialize(resource, laptop.access_token)).status).toBe(401)
      expect((await initialize(resource, tablet.access_token)).status).toBe(200)
      expect((await second.refresh(tablet.refresh_token, `${resource}/`)).status).toBe(400)
      const refresh = await second.refresh(tablet.refresh_token, resource)
      expect(refresh.status, await refresh.clone().text()).toBe(200)
      const rotated = await refresh.json()
      expect(rotated.refresh_token).not.toBe(tablet.refresh_token)
      const continued = await connectMcp(resource, rotated.access_token)
      try {
        const item = await findOnlyTool(continued, own)
        const result = await continued.callTool({
          name: 'patchbay.call',
          arguments: {
            ...item,
            arguments: { query: 'after restart' },
          },
        })
        expect(result.content).toEqual([{ type: 'text', text: 'Selected account result' }])
      } finally {
        await continued.close()
      }
      await page.reload()
      await expect(laptopRow).toHaveCount(0)
      await expect(tabletRow.getByText('Authorized', { exact: true })).toBeVisible()
    } finally {
      await mcp.close()
    }
  } finally {
    await first.close()
    await second.close()
    await outsiderContext.close()
    await app.close()
  }
})

test("a sibling sign-in clears the previous User's open Client authorization alert", async ({
  installation,
  page,
  context,
}) => {
  const { url: origin } = installation
  const resource = `${origin}/mcp`
  const app = await personalInstallation(installation)
  const previous = await personalClient(origin, 'Previous User Client')
  const current = await personalClient(origin, 'Current User Client')
  try {
    await app.claim(page)
    const previousWorkspace = new URL(page.url()).pathname
    const previousTokens = await delegate(page, previous, resource)
    await page.goto(origin + previousWorkspace)
    await page.getByRole('link', { name: 'Clients', exact: true }).click()
    await openClientAction(page, 'Previous User Client', 'Revoke')
    const alert = page.getByRole('alertdialog')
    await expect(alert.getByText(/Previous User Client will need/)).toBeVisible()

    const signedOut = await context.request.post(`${origin}/api/identity/logout`, {
      headers: app.headers,
      data: {},
    })
    expect(signedOut.status()).toBe(200)
    app.github.select(friend)
    const sibling = await context.newPage()
    const currentTokens = await delegate(sibling, current, resource, true)
    await sibling.goto(`${origin}/workspaces`)
    await visitPersonalWorkspace(sibling)
    await expect(sibling.getByText(friend.email, { exact: true })).toBeVisible()
    const currentWorkspace = new URL(sibling.url()).pathname

    await page.goBack()
    await expect(alert).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Workspace not found' })).toBeVisible()
    await visitWorkspaceDirectory(page)
    await expect(page.getByRole('link', { name: 'Personal Workspace (Personal)' })).toHaveAttribute(
      'href',
      currentWorkspace,
    )
    await page.getByRole('link', { name: 'Clients', exact: true }).click()
    await expect(page.getByText('Current User Client', { exact: true })).toBeVisible()
    await expect(page.getByText('Previous User Client', { exact: true })).toHaveCount(0)
    expect((await initialize(resource, currentTokens.access_token)).status).toBe(200)
    expect((await initialize(resource, previousTokens.access_token)).status).toBe(200)
  } finally {
    await previous.close()
    await current.close()
    await app.close()
  }
})

test('collaborative HTTPS proxy keeps the GitHub browser cookie away from the client callback', async ({
  installation,
  browser,
}) => {
  const proxy = await createTlsProxy(installation.directory, installation.url, '127.0.0.1')
  const context = await browser.newContext({ ignoreHTTPSErrors: true })
  try {
    const app = await personalInstallation(installation, { proxy })
    try {
      const { origin } = proxy
      const resource = `${origin}/mcp`
      const challenge = await proxy.request('/mcp')
      expect(challenge.status).toBe(401)
      expect(challenge.headers.get('www-authenticate')).toContain(
        `${origin}/.well-known/oauth-protected-resource/mcp`,
      )
      const metadata = await proxy.request('/.well-known/oauth-protected-resource/mcp')
      expect(await metadata.json()).toMatchObject({
        resource,
        authorization_servers: [`${origin}/oauth`],
      })
      const send: typeof fetch = async (input, init) => {
        const request = new Request(input, init)
        const url = new URL(request.url)
        expect(url.origin).toBe(origin)
        const body = request.body ? await request.text() : undefined

        return proxy.request(url.pathname + url.search, {
          method: request.method,
          headers: Object.fromEntries(request.headers),
          ...(body === undefined ? {} : { body }),
        })
      }
      const client = await controlledClient(
        origin,
        'HTTPS fixture client',
        'none',
        true,
        'mcp',
        send,
        'localhost',
      )
      try {
        const page = await context.newPage()
        await app.claim(page)
        const signedOut = await context.request.post(`${origin}/api/identity/logout`, {
          headers: app.headers,
          data: {},
        })
        expect(signedOut.status()).toBe(200)
        const exchangesBefore = app.github.tokenExchanges
        const tokens = await delegate(page, client, resource, true)
        expect(app.github.tokenExchanges).toBe(exchangesBefore + 1)
        const cookies = await context.cookies(origin)
        expect(cookies).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              name: expect.stringContaining('patchbay-identity'),
              secure: true,
              httpOnly: true,
            }),
          ]),
        )
        expect(client.callbackCookies).toEqual([undefined])
        const response = await proxy.request('/mcp', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${tokens.access_token}`,
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'initialize',
            params: {
              protocolVersion: '2025-06-18',
              capabilities: {},
              clientInfo: { name: 'HTTPS fixture client', version: '1' },
            },
          }),
        })
        expect(response.status).toBe(200)
      } finally {
        await client.close()
      }
    } finally {
      await app.close()
    }
  } finally {
    await context.close()
    await proxy.close()
  }
})
