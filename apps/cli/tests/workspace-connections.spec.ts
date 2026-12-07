import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { publicOAuthSetup, upstreamOAuthSetupSchema } from '@patchbay/contracts'
import type { APIRequestContext, Page } from '@playwright/test'
import { finishWorkspaceInvitation, friend, githubFixture } from './github-fixture.js'
import { type createInstallation, expect, test } from './installation.js'
import { readInvitationLink, selectInvitationRole } from './invitation-controls.js'
import { upstreamOAuthFixture } from './upstream-oauth.js'
import { visitPersonalWorkspace, visitWorkspaceDirectory } from './workspace-navigation.js'

const notionOrigin = 'https://mcp.notion.com'

test('provider Connections retain their Personal and Shared Workspace and authorization through restart', async ({
  installation,
  browser,
  context,
  page,
}) => {
  test.setTimeout(60_000)
  const code = await prepareCollaborativeInstallation(installation)
  const github = await githubFixture(installation.url)
  const upstream = await upstreamOAuthFixture(true, notionOrigin)
  const outsiderContext = await browser.newContext()

  const { url } = installation
  const notionTransport = fileURLToPath(new URL('./fixtures/notion-transport.mjs', import.meta.url))
  const serve = () => {
    return installation.launch(
      [
        'serve',
        '--data-dir',
        installation.dataDir,
        '--port',
        String(installation.port),
        '--origin',
        url,
      ],
      false,
      undefined,
      {
        ...github.environment,
        NODE_OPTIONS: `${github.environment.NODE_OPTIONS} --import ${notionTransport}`,
        PATCHBAY_TEST_NOTION_ORIGIN: upstream.transportOrigin,
      },
    )
  }
  const tokenExchanges = () => {
    return upstream.traffic.filter(({ path }) => path === '/token').length
  }
  const headers = {
    Origin: url,
    'Content-Type': 'application/json',
    'X-Patchbay-Request': '1',
  }
  let callback: URL | undefined

  try {
    await github.intercept(context)
    await github.intercept(outsiderContext)
    upstream.controls.scope = 'default'
    upstream.controls.resource = `${notionOrigin}/mcp`
    upstream.controls.uniqueTokens = true
    await context.route(`${notionOrigin}/**`, async (route) => {
      const requested = new URL(route.request().url())
      expect(requested.pathname).toBe('/authorize')
      callback = await upstream.callback(requested.href)
      await route.fulfill({
        contentType: 'text/html',
        body: `<a href="${callback.href.replaceAll('&', '&amp;')}">Approve fixture access</a>`,
      })
    })

    const server = serve()
    await server.ready()
    await page.goto(`${url}/setup`)
    await page.getByLabel('Setup code', { exact: true }).fill(code)
    await page.getByRole('button', { name: 'Continue with GitHub' }).click()
    await page.waitForURL('**/setup/confirm', { waitUntil: 'load' })
    await page.getByRole('button', { name: 'Confirm Installation Operator' }).click()
    await visitPersonalWorkspace(page)
    const personal = new URL(page.url()).pathname

    await visitWorkspaceDirectory(page)
    await page.getByRole('link', { name: 'Create Shared Workspace' }).click()
    await page.getByLabel('Workspace name').fill('Fixture Studio')
    await page.getByRole('button', { name: 'Create Shared Workspace' }).click()
    await expect(page.getByRole('heading', { name: 'Fixture Studio' })).toBeVisible()
    const shared = new URL(page.url()).pathname

    github.select(friend)
    const outsider = await outsiderContext.newPage()
    await outsider.goto(`${url}/login`, { waitUntil: 'load' })
    await outsider.getByRole('button', { name: 'Continue with GitHub' }).click()
    await visitPersonalWorkspace(outsider)
    await expect(outsider.getByText(friend.email, { exact: true })).toBeVisible()
    const otherPersonal = new URL(outsider.url()).pathname

    const otherTab = await context.newPage()
    await otherTab.goto(`${url}${shared}`)
    upstream.controls.account = 'studio'
    await beginNotion(page, 'Fixture Studio (Shared Workspace)')
    const studioCallback = requireCallback(callback)
    expect(studioCallback.pathname).toMatch(new RegExp(`^/api${shared}/upstream/oauth/callback/`))

    await visitPersonalWorkspace(otherTab)
    await expect(otherTab).toHaveURL(`${url}${personal}`)
    const personalConnections = otherTab
      .getByRole('navigation', { name: 'Workspace resources' })
      .getByRole('link', {
        name: 'Connections',
        exact: true,
      })
    const personalList = `/connections?workspace=${personal.split('/').at(-1)}`
    await expect(personalConnections).toHaveAttribute('href', personalList)
    await personalConnections.click()
    await expect(otherTab).toHaveURL(url + personalList)
    await otherTab.reload()
    await expect(otherTab).toHaveURL(url + personalList)
    await expect(otherTab.getByRole('combobox', { name: 'Filter by workspace' })).toContainText(
      'Personal Workspace',
    )
    await expect(otherTab.getByText('No connections in these workspaces yet.')).toBeVisible()

    // Both submissions use a valid OAuth response. One comes from the same
    // browser under a different Workspace URL, and one from another User.
    const wrongWorkspace = studioCallback.pathname.replace(shared, personal)
    const wrongScope = await complete(otherTab.request, wrongWorkspace, studioCallback.search)
    expect(wrongScope.ok()).toBe(false)
    expect(await wrongScope.json()).toMatchObject({
      error: { code: 'UPSTREAM_OAUTH_CALLBACK_FAILED' },
    })
    const outside = await complete(outsider.request, studioCallback.pathname, studioCallback.search)
    expect(outside.status()).toBe(404)
    expect(tokenExchanges()).toBe(0)

    await approveNotion(page, shared)
    const studioConnection = page.url()
    const studioId = new URL(studioConnection).pathname.split('/').filter(Boolean).at(-1)
    expect(studioId).toBeTruthy()

    const studioEndpoint = `${url}/api${shared}/connections/${studioId}`
    const correctScope = await page.request.get(studioEndpoint)
    expect(correctScope.ok()).toBe(true)
    expect(await correctScope.json()).toMatchObject({
      id: studioId,
      workspaceId: shared.split('/').at(-1),
      credential: { type: 'oauth', configured: true },
    })
    const wrongEndpoint = `${url}/api${personal}/connections/${studioId}`
    const outsiderEndpoint = `${url}/api${otherPersonal}/connections/${studioId}`
    for (const [request, endpoint, status] of [
      [otherTab.request, wrongEndpoint, 409],
      [outsider.request, studioEndpoint, 404],
      [outsider.request, outsiderEndpoint, 409],
    ] as const) {
      expect((await request.get(endpoint)).status()).toBe(status)
      expect((await request.delete(endpoint, { headers, data: { revision: 3 } })).status()).toBe(
        status,
      )
    }
    await outsider.goto(studioConnection)
    await expect(outsider.getByRole('heading', { name: 'Workspace not found' })).toBeVisible()
    await outsider.goto(`${url}/connections?workspace=${shared.split('/').at(-1)}`)
    await expect(outsider.getByRole('alert')).toContainText('Workspace unavailable')
    await expect(outsider.getByRole('link', { name: 'Add Connection' })).toHaveCount(0)

    await otherTab.goto(`${url}${personal}`)
    upstream.controls.account = 'personal'
    callback = undefined
    await beginNotion(otherTab, 'Personal Workspace')
    await approveNotion(otherTab, personal)
    const personalConnection = otherTab.url()
    expect(tokenExchanges()).toBe(2)

    await checkTools(page, 'studio')
    await checkTools(otherTab, 'personal')
    await server.stop()
    const restarted = serve()
    await restarted.ready()

    await page.goto(studioConnection)
    await otherTab.goto(personalConnection)
    await checkTools(page, 'studio')
    await checkTools(otherTab, 'personal')
    expect(tokenExchanges()).toBe(2)
    await page.getByRole('link', { name: 'Tools', exact: true }).click()
    await expect(
      page.getByRole('region', { name: 'Observed tools' }).getByText('search', { exact: true }),
    ).toBeVisible()
    expect((await outsider.request.get(studioEndpoint)).status()).toBe(404)
    expect((await otherTab.request.get(wrongEndpoint)).status()).toBe(409)
    expect((await page.request.get(`${url}/api/management/v1/connections`)).status()).toBe(404)

    await page.getByRole('link', { name: 'Settings', exact: true }).click()
    await page.getByLabel('Connection name', { exact: true }).fill('Studio Notion')
    await page.getByRole('button', { name: 'Save Connection' }).click()
    await expect(page.getByRole('heading', { name: 'Studio Notion', exact: true })).toBeVisible()
    await expect(otherTab.getByRole('heading', { name: 'Notion', exact: true })).toBeVisible()

    const staleContext = await browser.newContext({
      storageState: await context.storageState(),
    })
    try {
      const stale = await staleContext.newPage()
      await stale.goto(studioConnection)
      await stale.getByRole('link', { name: 'Settings', exact: true }).click()
      await stale.getByRole('button', { name: 'Remove Connection' }).click()
      await expect(stale.getByRole('alertdialog').getByText('Remove Studio Notion?')).toBeVisible()
      await staleContext.clearCookies()
      await staleContext.addCookies(await outsiderContext.cookies(url))
      await stale.getByRole('button', { name: 'Confirm removal' }).click()
      await expect(stale.getByRole('alertdialog')).toHaveCount(0)
      await expect(stale.getByRole('heading', { name: 'Workspace not found' })).toBeVisible()
      await expect(stale.getByText('Studio Notion', { exact: true })).toHaveCount(0)
      expect((await context.request.get(studioEndpoint)).ok()).toBe(true)
    } finally {
      await staleContext.close()
    }

    await page.getByRole('link', { name: 'Settings', exact: true }).click()
    await page.getByRole('button', { name: 'Remove Connection' }).click()
    await page.getByRole('button', { name: 'Confirm removal' }).click()
    await expect(page.getByText('No connections in these workspaces yet.')).toBeVisible()
    await checkTools(otherTab, 'personal')
  } finally {
    await outsiderContext.close()
    await upstream.close()
    await github.close()
  }

  function complete(request: APIRequestContext, path: string, query: string) {
    return request.post(`${url}${path}/complete`, { headers, data: { query } })
  }

  async function checkTools(target: Page, account: string) {
    const first = upstream.resource.calls.length
    await target.getByRole('button', { name: 'Refresh tools', exact: true }).click()
    await expect(target.getByRole('heading', { name: 'Tool discovery completed' })).toBeVisible()
    await expect
      .poll(() => {
        return upstream.resource.calls
          .slice(first)
          .filter(({ method }) => method === 'tools/list')
          .map(({ authorization }) => {
            return upstream.accessTokens.get(authorization?.replace(/^Bearer /, '') ?? '')
          })
      })
      .toEqual([account])
  }
})

test('a retained SQLite Workspace Gmail Connection enables attachments with its saved consent', async ({
  installation,
  context,
  page,
}) => {
  const launcher = process.env.PATCHBAY_TEST_SQLITE_CUTOVER_LAUNCHER
  test.skip(
    !launcher,
    'Set PATCHBAY_TEST_SQLITE_CUTOVER_LAUNCHER to the retained SQLite release launcher.',
  )
  test.setTimeout(60_000)
  const { url } = installation
  const github = await githubFixture(url)
  const google = await upstreamOAuthFixture(false, 'https://accounts.google.com')
  google.controls.authorizationPath = '/o/oauth2/v2/auth'
  google.controls.tokenEndpoint = 'https://oauth2.googleapis.com/token'
  google.controls.scope = 'https://www.googleapis.com/auth/gmail.readonly'
  const options = [
    'serve',
    '--data-dir',
    installation.dataDir,
    '--port',
    String(installation.port),
    '--origin',
    url,
  ]
  const transport = fileURLToPath(new URL('./fixtures/notion-transport.mjs', import.meta.url))
  const environment = {
    ...github.environment,
    NODE_OPTIONS: `${github.environment.NODE_OPTIONS} --import ${transport}`,
    PATCHBAY_TEST_GOOGLE_ORIGIN: google.transportOrigin,
  }
  try {
    const code = await prepareCollaborativeInstallation(installation, false, launcher)
    await github.intercept(context)
    const original = installation.launch(options, false, undefined, environment, launcher)
    await original.ready()
    await page.goto(`${url}/setup`)
    await page.getByLabel('Setup code').fill(code)
    await page.getByRole('button', { name: 'Continue with GitHub' }).click()
    await page.getByRole('button', { name: 'Confirm Installation Operator' }).click()
    await visitPersonalWorkspace(page)

    await page.goto(`${page.url()}/connections/new`)
    await page.getByRole('link', { name: 'Gmail', exact: true }).click()
    await page.getByLabel('Connection name', { exact: true }).fill('Retained Gmail')
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await page.getByRole('button', { name: 'Add connection', exact: true }).click()
    await page.getByLabel('Google client ID', { exact: true }).fill('fixture-google-app')
    await page.getByLabel('Google client secret', { exact: true }).fill('fixture-google-secret')
    await page.getByRole('button', { name: 'Save app setup', exact: true }).click()
    await page.route(`${google.origin}${google.controls.authorizationPath}?*`, async (route) => {
      const callback = await google.callback(route.request().url())
      await route.fulfill({ status: 302, headers: { Location: callback.href } })
    })
    await page.getByRole('button', { name: 'Authorize / reconnect' }).click()
    await page.getByRole('button', { name: 'Confirm and use this account' }).click()
    await expect(page.getByRole('button', { name: 'Refresh tools', exact: true })).toBeVisible()
    const connection = new URL(page.url())
    const oauthExchanges = google.traffic.filter(({ path }) => path === '/token').length
    expect(oauthExchanges).toBe(1)
    await original.stop()

    const updated = installation.launch(options, false, undefined, environment)
    await updated.ready()
    await page.goto(connection.href)
    await page.getByRole('button', { name: 'Refresh tools', exact: true }).click()
    await expect(page.getByText('Tools refreshed. 3 supported tools.')).toBeVisible()
    await page.getByRole('button', { name: 'Enable Gmail attachments', exact: true }).click()
    await expect(page.getByText('Tools refreshed. 4 supported tools.')).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Enable Gmail attachments', exact: true }),
    ).toHaveCount(0)
    expect(google.traffic.filter(({ path }) => path === '/token')).toHaveLength(oauthExchanges)
    const details = await context.request.get(`${url}/api${connection.pathname}`)
    expect(details.ok()).toBe(true)
    const receipt = await details.json()
    expect(receipt).toMatchObject({
      catalog: { applied: { providerId: 'gmail', revision: 2 } },
      credential: { type: 'oauth', configured: true },
      gmailAttachmentUpdateAvailable: false,
    })
  } finally {
    await google.close()
    await github.close()
  }
})

test('Workspace managers cannot approve private Connection or OAuth destinations', async ({
  installation,
  context,
  page,
}) => {
  const upstream = await upstreamOAuthFixture(true)
  try {
    await openPersonalWorkspace(installation, page, ['--dev-upstream-oauth'])
    const workspace = new URL(page.url()).pathname
    const endpoint = `${installation.url}/api${workspace}/connections`
    const headers = browserHeaders(installation.url)
    const rejected = await context.request.post(endpoint, {
      headers,
      data: connectionInput(upstream.resource.endpoint, 'internal'),
    })
    expect(rejected.status()).toBe(403)
    const literalDenied = await context.request.post(endpoint, {
      headers,
      data: connectionInput(upstream.resource.endpoint, 'public'),
    })
    expect(literalDenied.status()).toBe(400)

    const created = await context.request.post(endpoint, {
      headers,
      data: connectionInput('https://provider.example.test/mcp', 'public'),
    })
    expect(created.status()).toBe(201)
    const { id, revision } = await created.json()
    const detail = `${endpoint}/${id}`
    const edited = await context.request.patch(detail, {
      headers,
      data: {
        ...connectionInput(upstream.resource.endpoint, 'internal'),
        revision,
      },
    })
    expect(edited.status()).toBe(403)
    const setup = upstreamOAuthSetupSchema.parse(upstream.setup())
    const publicSetup = publicOAuthSetup(setup)
    for (const [operation, input] of [
      ['guidance', publicSetup],
      ['setup', setup],
    ] as const) {
      const denied = await context.request.post(`${detail}/oauth/${operation}`, {
        headers,
        data: { revision, setup: input },
      })
      const failure = await denied.json()
      expect(denied.status(), JSON.stringify(failure)).toBe(403)
      expect(failure).toMatchObject({
        error: { code: 'WORKSPACE_NETWORK_FORBIDDEN' },
      })
    }
    expect(upstream.traffic).toEqual([])
    expect(upstream.resource.calls).toEqual([])

    await page.goto(`${installation.url}${workspace}/connections/${id}/settings`)
    await expect(page.getByLabel('Connection name')).toBeVisible()
    await expect(page.getByLabel('Network access')).toHaveCount(0)
  } finally {
    await upstream.close()
  }
})

test('Connection Settings and OAuth keep drafts through refetch and reject stale revisions', async ({
  installation,
  context,
  page,
}) => {
  await openPersonalWorkspace(installation, page)
  const workspace = new URL(page.url()).pathname
  const endpoint = `${installation.url}/api${workspace}/connections`
  const created = await context.request.post(endpoint, {
    headers: browserHeaders(installation.url),
    data: connectionInput('https://provider.example.test/mcp', 'public'),
  })
  expect(created.status()).toBe(201)
  const { id } = await created.json()
  const settingsUrl = `${installation.url}${workspace}/connections/${id}/settings`
  const second = await context.newPage()
  await second.goto(settingsUrl)
  await expect(second.getByLabel('Connection name')).toBeVisible()
  await page.goto(settingsUrl)
  const draft = page.getByLabel('Connection name')
  await draft.fill('Unfinished draft')

  await second.getByLabel('Connection name').fill('Saved in second tab')
  await second.getByRole('button', { name: 'Save Connection' }).click()
  await expect(second.getByRole('heading', { name: 'Saved in second tab' })).toBeVisible()

  const inspectRequest = (url: URL) => {
    return url.pathname.startsWith('/_serverFn/') && decodeURIComponent(url.search).includes(id)
  }
  await page.route(inspectRequest, (route) => route.abort())
  await refreshVisibleQueries(page)
  await expect(page.getByRole('alert').filter({ hasText: 'Your draft is retained' })).toBeVisible()
  await expect(draft).toHaveValue('Unfinished draft')

  await page.unroute(inspectRequest)
  await expect(async () => {
    await refreshVisibleQueries(page)
    await expect(page.getByRole('heading', { name: 'Saved in second tab' })).toBeVisible({
      timeout: 1_000,
    })
  }).toPass({ timeout: 5_000 })
  await expect(draft).toHaveValue('Unfinished draft')

  await page.getByRole('button', { name: 'Save Connection' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'The Connection changed' })).toBeVisible()
  await expect(draft).toHaveValue('Unfinished draft')
  const live = await context.request.get(`${endpoint}/${id}`)
  expect(await live.json()).toMatchObject({ name: 'Saved in second tab' })

  await page.getByRole('link', { name: 'Authentication', exact: true }).click()
  const oauthDraft = page.getByLabel('OAuth app setup JSON')
  await expect(oauthDraft).toBeVisible()
  const original = await oauthDraft.inputValue()
  const draftJson = JSON.stringify({
    ...JSON.parse(original),
    appId: 'unfinished-draft-app',
    issuer: 'https://127.0.0.1',
  })
  await oauthDraft.fill(draftJson)

  await second.getByRole('link', { name: 'Settings', exact: true }).click()
  await second.getByLabel('Connection name').fill('Updated again')
  await second.getByRole('button', { name: 'Save Connection' }).click()
  await expect(second.getByRole('heading', { name: 'Updated again' })).toBeVisible()
  await expect(async () => {
    await refreshVisibleQueries(page)
    await expect(page.getByRole('heading', { name: 'Updated again', exact: true })).toBeVisible({
      timeout: 1_000,
    })
  }).toPass({ timeout: 5_000 })

  await page.getByRole('button', { name: 'Save app setup', exact: true }).click()
  await expect(
    page.getByRole('alert').filter({ hasText: 'Refresh this OAuth Connection' }).first(),
  ).toBeVisible()
  await expect(oauthDraft).toHaveValue(draftJson)
})

test('Shared Workspace Admins manage Connections and ordinary Members have read access', async ({
  installation,
  browser,
  page,
}) => {
  test.setTimeout(60_000)
  const { url } = installation
  const github = await githubFixture(url)
  const adminContext = await browser.newContext()
  const memberContext = await browser.newContext()
  const memberAccount = {
    id: 789,
    login: 'member',
    email: 'member@example.test',
  }
  try {
    const code = await prepareCollaborativeInstallation(installation, false)
    await claimPersonalWorkspace(installation, page, github, code)
    await visitWorkspaceDirectory(page)
    await page.getByRole('link', { name: 'Create Shared Workspace' }).click()
    await page.getByLabel('Workspace name').fill('Role Test Studio')
    await page.getByRole('button', { name: 'Create Shared Workspace' }).click()
    await expect(page.getByRole('heading', { name: 'Role Test Studio', exact: true })).toBeVisible()
    const workspace = page.url()

    const admin = await adminContext.newPage()
    const member = await memberContext.newPage()
    await github.intercept(adminContext)
    await github.intercept(memberContext)
    await invite(page, admin, friend, 'Workspace Admin')
    await invite(admin, member, memberAccount, 'Workspace Member')

    const roster = await member.request.get(`${url}/api${new URL(workspace).pathname}/members`)
    expect(roster.status()).toBe(200)
    expect(await roster.json()).toMatchObject({
      members: expect.arrayContaining([
        expect.objectContaining({
          id: expect.any(String),
          name: friend.login,
          role: 'admin',
          canRemove: false,
        }),
      ]),
    })
    await expect(member.getByRole('button', { name: 'Remove member' })).toHaveCount(0)

    const collection = `${url}/api${new URL(workspace).pathname}/connections`
    const headers = browserHeaders(url)
    const settings = connectionInput('https://provider.example.test/mcp', 'public')
    await admin.goto(workspace)
    await admin
      .getByRole('navigation', { name: 'Workspace resources' })
      .getByRole('link', { name: 'Connections', exact: true })
      .click()
    await expect(admin.getByRole('link', { name: 'Add Connection', exact: true })).toBeVisible()
    const created = await admin.request.post(collection, {
      headers,
      data: settings,
    })
    expect(created.status()).toBe(201)
    const { id } = await created.json()

    const details = `${workspace}/connections/${id}`
    await admin.goto(`${details}/settings`)
    await admin.getByLabel('Connection name', { exact: true }).fill('Admin-managed Connection')
    await admin.getByRole('button', { name: 'Save Connection' }).click()
    await expect(
      admin.getByRole('heading', {
        name: 'Admin-managed Connection',
        exact: true,
      }),
    ).toBeVisible()

    await member
      .getByRole('navigation', { name: 'Workspace resources' })
      .getByRole('link', { name: 'Connections', exact: true })
      .click()
    await expect(member.getByRole('link', { name: 'Add Connection', exact: true })).toHaveCount(0)
    await member.getByRole('link', { name: /Admin-managed Connection/ }).click()
    await expect(
      member.getByRole('heading', {
        name: 'Admin-managed Connection',
        exact: true,
      }),
    ).toBeVisible()
    await expect(member.getByRole('link', { name: 'Settings', exact: true })).toHaveCount(0)
    await expect(member.getByRole('link', { name: 'Authentication', exact: true })).toHaveCount(0)
    await expect(member.getByRole('button', { name: 'Refresh tools' })).toHaveCount(0)

    const endpoint = `${collection}/${id}`
    const observed = await member.request.get(endpoint)
    expect(observed.status()).toBe(200)
    const { revision } = await observed.json()
    for (const request of [
      member.request.post(collection, {
        headers,
        data: { ...settings, name: 'Member Connection' },
      }),
      member.request.patch(endpoint, {
        headers,
        data: { ...settings, revision },
      }),
      member.request.delete(endpoint, { headers, data: { revision } }),
      member.request.post(`${endpoint}/probe`, { headers }),
      member.request.get(`${endpoint}/oauth`),
      member.request.post(`${endpoint}/oauth/start`, {
        headers,
        data: { revision },
      }),
    ]) {
      const denied = await request
      expect(denied.status()).toBe(403)
      expect(await denied.json()).toMatchObject({
        error: { code: 'FORBIDDEN' },
      })
    }

    const stillSaved = await admin.request.get(endpoint)
    expect(await stillSaved.json()).toMatchObject({
      name: 'Admin-managed Connection',
      revision,
    })
  } finally {
    await adminContext.close()
    await memberContext.close()
    await github.close()
  }

  async function invite(
    inviter: Page,
    invitee: Page,
    account: typeof friend,
    role: 'Workspace Admin' | 'Workspace Member',
  ) {
    const workspace = inviter.url()
    await inviter.getByRole('button', { name: 'Invite member' }).click()
    await inviter.getByLabel('Recipient email').fill(account.email)
    await selectInvitationRole(inviter, role)
    await inviter.getByRole('button', { name: 'Create invitation' }).click()
    const invitationUrl = await readInvitationLink(inviter)
    github.select(account)
    await invitee.goto(invitationUrl)
    await invitee.getByRole('button', { name: 'Continue with GitHub' }).click()
    await finishWorkspaceInvitation(invitee, workspace)
    await expect(invitee.locator('[data-slot="badge"]').filter({ hasText: role })).toBeVisible()
  }
})

function browserHeaders(origin: string) {
  return {
    Origin: origin,
    'Content-Type': 'application/json',
    'X-Patchbay-Request': '1',
  }
}

function connectionInput(endpoint: string, network: 'public' | 'internal') {
  return {
    name: 'Fixture Connection',
    providerName: 'Fixture',
    endpoint,
    network,
    allowPlaintextCredentials: network === 'internal',
    protocolVersion: '2025-03-26',
    credential: { type: 'oauth' },
  }
}

async function refreshVisibleQueries(page: Page) {
  await page.bringToFront()
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
}

async function openPersonalWorkspace(
  installation: Awaited<ReturnType<typeof createInstallation>>,
  page: Page,
  options: string[] = [],
) {
  const code = await prepareCollaborativeInstallation(installation)
  const github = await githubFixture(installation.url)
  try {
    await claimPersonalWorkspace(installation, page, github, code, options)
  } finally {
    await github.close()
  }
}

async function claimPersonalWorkspace(
  installation: Awaited<ReturnType<typeof createInstallation>>,
  page: Page,
  github: Awaited<ReturnType<typeof githubFixture>>,
  code: string,
  options: string[] = [],
) {
  await github.intercept(page.context())
  const server = installation.launch(
    [
      'serve',
      '--data-dir',
      installation.dataDir,
      '--port',
      String(installation.port),
      '--origin',
      installation.url,
      ...options,
    ],
    false,
    undefined,
    github.environment,
  )
  await server.ready()
  await page.goto(`${installation.url}/setup`)
  await page.getByLabel('Setup code').fill(code)
  await page.getByRole('button', { name: 'Continue with GitHub' }).click()
  await page.waitForURL('**/setup/confirm', { waitUntil: 'load' })
  await page.getByRole('button', { name: 'Confirm Installation Operator' }).click()
  await visitPersonalWorkspace(page)
}

async function prepareCollaborativeInstallation(
  installation: Awaited<ReturnType<typeof createInstallation>>,
  enableSignup = true,
  launcher?: string,
) {
  const output = join(installation.directory, 'setup-code')
  const issued = await installation
    .launch(
      ['operator', 'setup', '--data-dir', installation.dataDir, '--output', output, '--json'],
      false,
      undefined,
      {},
      launcher,
    )
    .result()
  expect(issued.code, issued.stderr).toBe(0)
  if (enableSignup) {
    const signup = await installation
      .launch([
        'operator',
        'signup',
        '--data-dir',
        installation.dataDir,
        '--public-signup',
        'on',
        '--json',
      ])
      .result()
    expect(signup.code, signup.stderr).toBe(0)
  }
  const code = await readFile(output, 'utf8')

  return code.trim()
}

function requireCallback(url: URL | undefined) {
  if (!url) {
    throw new Error('The fixture provider did not receive authorization.')
  }

  return url
}

async function beginNotion(page: Page, destination: string) {
  await page
    .getByRole('navigation', { name: 'Workspace resources' })
    .getByRole('link', { name: 'Connections', exact: true })
    .click()
  await page.getByRole('link', { name: 'Add Connection', exact: true }).click()
  const notion = page.getByRole('link', { name: 'Notion', exact: true })
  await expect(notion).toBeVisible()
  await notion.click()
  await expect(page.getByRole('heading', { name: 'Connect Notion' })).toBeVisible()
  await expect(page.getByText(`Destination: ${destination}`, { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(page.getByText(`Destination: ${destination}`, { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Continue to Notion', exact: true }).click()
  await expect(page.getByRole('link', { name: 'Approve fixture access' })).toBeVisible()
}

async function approveNotion(page: Page, workspace: string) {
  await page.getByRole('link', { name: 'Approve fixture access' }).click()
  await expect(page).toHaveURL((target) => {
    return (
      target.pathname.startsWith(`${workspace}/connections/`) &&
      target.pathname.endsWith('/authentication') &&
      target.searchParams.has('upstreamAttempt')
    )
  })
  await page.getByRole('button', { name: 'Confirm and use this account' }).click()
  await expect(page.getByRole('heading', { name: 'Notion', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Refresh tools' })).toBeVisible()
}
