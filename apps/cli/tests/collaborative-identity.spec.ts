import { existsSync } from 'node:fs'
import { readFile, rename, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  githubAuthorizationSchema,
  installationStatusSchema,
  workspaceIdSchema,
} from '@patchbay/contracts'
import type { APIRequestContext, Browser, BrowserContext, Page } from '@playwright/test'
import { friend, githubFixture, operator } from './github-fixture.js'
import { httpRequest } from './http.js'
import {
  availableLoopbackPort,
  createInstallation,
  expect,
  test,
  testCommandTimeoutMs,
} from './installation.js'
import { readInvitationLink } from './invitation-controls.js'
import {
  createPostgresDatabase,
  interruptPostgresIdentityInsert,
  pausePostgresOriginRecording,
  postgresBin,
} from './postgres-installation.js'
import {
  signOutAccount,
  visitPersonalWorkspace,
  visitWorkspaceDirectory,
} from './workspace-navigation.js'

type Installation = Awaited<ReturnType<typeof createInstallation>>

const postgresTest = test.extend<{ database: Awaited<ReturnType<typeof createPostgresDatabase>> }>({
  // Playwright requires an object pattern to declare fixture dependencies.
  // biome-ignore lint/correctness/noEmptyPattern: this fixture has no dependencies
  database: async ({}, use) => {
    const database = await createPostgresDatabase()
    try {
      await use(database)
    } finally {
      await database.dispose()
    }
  },
  installation: async ({ database }, use) => {
    const installation = await createInstallation({ PATCHBAY_DATABASE_URL: database.url })
    try {
      await use(installation)
    } finally {
      await installation.dispose()
    }
  },
})

function serveArguments(installation: Installation) {
  return [
    'serve',
    '--data-dir',
    installation.dataDir,
    '--port',
    String(installation.port),
    '--origin',
    installation.url,
  ]
}

async function issueSetup(installation: Installation, name = 'setup-code') {
  const output = join(installation.directory, name)
  const result = await installation
    .launch(['operator', 'setup', '--data-dir', installation.dataDir, '--output', output, '--json'])
    .result()
  expect(result.code, result.stderr).toBe(0)
  const delivered = await readFile(output, 'utf8')
  const code = delivered.trim()
  const file = await stat(output)
  expect(file.mode & 0o777).toBe(0o600)
  expect(result.stdout + result.stderr).not.toContain(code)

  return code
}

async function reachConfirmation(page: Page, url: string, code: string) {
  await page.goto(`${url}/setup`)
  await page.getByLabel('Setup code', { exact: true }).fill(code)
  await page.getByRole('button', { name: 'Continue with GitHub' }).click()
  await expect(page.getByRole('heading', { name: 'Confirm Installation Operator' })).toBeVisible()
}

async function githubSignIn(page: Page, url: string) {
  await page.goto(`${url}/login`)
  await page.getByRole('button', { name: /^(Sign in|Continue) with GitHub$/ }).click()
}

function browserHeaders(origin: string) {
  return {
    Origin: origin,
    'Content-Type': 'application/json',
    'X-Patchbay-Request': '1',
  }
}

function submitConfirmation(client: APIRequestContext, origin: string, githubAccountId: number) {
  return client.post(`${origin}/api/identity/confirm-operator`, {
    headers: browserHeaders(origin),
    data: { githubAccountId: String(githubAccountId) },
  })
}

async function createSharedWorkspace(page: Page, name: string) {
  await visitWorkspaceDirectory(page)
  await page.getByRole('link', { name: 'Create Shared Workspace' }).click()
  await expect(page.getByRole('heading', { name: 'Create Shared Workspace' })).toBeVisible()
  await page.getByLabel('Workspace name').fill(name)
  await page.getByRole('button', { name: 'Create Shared Workspace' }).click()
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
  await expect(page).toHaveURL(/\/workspaces\/[0-9a-f-]{36}$/)

  return page.url()
}

async function browseWorkspaceLibrary(installation: Installation, page: Page, postgres: boolean) {
  test.setTimeout(60_000)
  const code = await issueSetup(installation)
  const github = await githubFixture(installation.url)
  try {
    await github.intercept(page.context())
    const server = installation.launch(
      serveArguments(installation),
      false,
      undefined,
      github.environment,
    )
    await server.ready()
    await reachConfirmation(page, installation.url, code)
    await page.getByRole('button', { name: 'Confirm Installation Operator' }).click()
    await expect(page).toHaveURL(`${installation.url}/connections`)
    const navigation = page.getByRole('navigation', { name: 'Main navigation' })
    await expect(navigation.getByRole('link')).toHaveText([
      'Workspaces',
      'Connections',
      'Clients',
      'Activity',
    ])
    const accountMenu = page.getByRole('button', { name: /Account menu for/ })
    const popover = page.getByRole('dialog', { name: 'Account menu' })
    await accountMenu.click()
    await expect(popover).toBeVisible()
    await expect(popover).toHaveAttribute('data-side', 'right')
    await page.keyboard.press('Escape')
    await expect(popover).toHaveCount(0)
    await expect(accountMenu).toBeFocused()
    await accountMenu.click()
    await popover.getByRole('link', { name: 'Profile', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Profile' })).toBeVisible()
    await expect(page.getByText(operator.email)).toBeVisible()
    await createSharedWorkspace(page, 'Archive')
    const studio = await createSharedWorkspace(page, 'Studio')
    await expect(page.getByText(operator.login, { exact: true }).last()).toBeVisible()
    const directoryResponse = page.waitForResponse(async (response) => {
      if (!response.ok() || !response.url().includes('/_serverFn/')) {
        return false
      }
      const body = await response.text()
      return body.includes('Studio') && body.includes('capabilities') && body.includes('Archive')
    })
    await navigation.getByRole('link', { name: 'Connections' }).click()
    await page.getByRole('link', { name: 'Add Connection' }).click()
    await expect(page.getByRole('link', { name: 'GitHub', exact: true })).toBeVisible()
    await page.screenshot({
      path: test.info().outputPath('app-library-desktop.png'),
      animations: 'disabled',
    })
    const desktop = page.viewportSize()
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(page.getByRole('searchbox', { name: 'Search apps' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    await page.screenshot({
      path: test.info().outputPath('app-library-mobile.png'),
      animations: 'disabled',
    })
    if (desktop) {
      await page.setViewportSize(desktop)
    }
    await page.getByRole('button', { name: 'Developer tools', exact: true }).click()
    await page.getByRole('searchbox', { name: 'Search apps' }).fill('github')
    const directoryUrl = (await directoryResponse).url()
    await page.route(directoryUrl, (route) => route.abort('failed'))
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
    const alert = page.getByRole('alert').filter({ hasText: 'Workspaces could not be loaded' })
    await expect(alert).toBeVisible()
    await expect(page.getByRole('searchbox', { name: 'Search apps' })).toHaveValue('github')
    await page.unroute(directoryUrl)
    await alert.getByRole('button', { name: 'Retry' }).click()
    await expect(alert).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Supabase', exact: true })).toHaveCount(0)
    await page.getByRole('link', { name: 'GitHub', exact: true }).click()
    await page.getByRole('link', { name: 'Studio', exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`${new URL(studio).pathname}/connections/new/app`))
    await page.reload()
    await expect(page.getByText('Destination: Studio (Shared Workspace)')).toBeVisible()
    if (postgres) {
      await expect(page.getByRole('heading', { name: 'Connect GitHub' })).toBeVisible()
      await expect(page.getByLabel('Server URL')).toHaveValue('https://api.githubcopilot.com/mcp/')
    }
    await navigation.getByRole('link', { name: 'Connections' }).click()
    const workspaceFilter = page.getByRole('combobox', { name: 'Filter by workspace' })
    await workspaceFilter.click()
    await page.getByRole('option', { name: 'Studio' }).click()
    await expect(workspaceFilter).toHaveAttribute('aria-expanded', 'false')
    await page.getByRole('link', { name: 'Add Connection' }).click()
    await page.getByRole('link', { name: /Add MCP server/ }).click()
    await expect(page).toHaveURL(`${studio}/connections/new/mcp`)
    if (postgres) {
      const authentication = page.getByRole('radiogroup', { name: 'Authentication' })
      const options = authentication.getByRole('radio')
      await expect(options).toHaveCount(3)
      const rows = await options.evaluateAll((radios) =>
        radios.map((radio) => radio.getBoundingClientRect().top),
      )
      expect(new Set(rows).size).toBe(1)
    }
    await page.getByLabel('Connection name').fill('Studio tools')
    await page.getByLabel('Server URL').fill('https://example.com/mcp')
    await page.getByRole('button', { name: 'Save Connection' }).click()
    await expect(page.getByRole('heading', { name: 'Studio tools', exact: true })).toBeVisible()
    const connectionBreadcrumb = page.getByRole('navigation', { name: 'breadcrumb', exact: true })
    await expect(connectionBreadcrumb.locator('[aria-current="page"]')).toHaveText('Studio tools')
    await connectionBreadcrumb.getByRole('link', { name: 'Connections', exact: true }).click()
    await expect(workspaceFilter).toContainText('Studio')
    const connectionLink = page.getByRole('link', { name: /Studio tools/ })
    await expect(connectionLink).toBeVisible()
    const workspaceId = new URL(studio).pathname.slice('/workspaces/'.length)
    const workspaceRead = (url: URL) =>
      url.pathname.startsWith('/_serverFn/') && url.search.includes(workspaceId)
    const pendingRead = page.waitForRequest((request) => workspaceRead(new URL(request.url())))
    let releaseRead = () => {}
    const heldRead = new Promise<void>((resolve) => {
      releaseRead = resolve
    })
    await page.route(
      workspaceRead,
      async (route) => {
        await heldRead
        await route.continue()
      },
      { times: 1 },
    )
    await connectionLink.click()
    const request = await pendingRead
    try {
      await expect(page.getByRole('heading', { name: 'Connections', exact: true })).toBeVisible()
      await expect(connectionBreadcrumb.locator('[aria-current="page"]')).toHaveText('Connections')
    } finally {
      releaseRead()
      await request.response()
    }
    await expect(connectionBreadcrumb.locator('[aria-current="page"]')).toHaveText('Studio tools')
    await connectionBreadcrumb.getByRole('link', { name: 'Connections', exact: true }).click()
    await workspaceFilter.click()
    await page.getByRole('option', { name: 'Personal Workspace' }).click()
    await expect(workspaceFilter).toHaveAttribute('aria-expanded', 'false')
    await expect(page.getByRole('link', { name: /Studio tools/ })).toHaveCount(0)
    await workspaceFilter.click()
    await page.getByRole('option', { name: 'Archive' }).click()
    await expect(workspaceFilter).toHaveAttribute('aria-expanded', 'false')
    await expect(workspaceFilter).toContainText('Archive')
    await expect(page.getByRole('link', { name: /Studio tools/ })).toHaveCount(0)
    await workspaceFilter.press('Enter')
    await expect(workspaceFilter).toHaveAttribute('aria-expanded', 'true')
    await expect(page.getByRole('option', { selected: true, name: 'Archive' })).toBeFocused()
    await expect(page.getByRole('option', { selected: true })).toHaveCount(1)
    await page.keyboard.press('Home')
    await expect(page.getByRole('option', { name: 'All workspaces' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(workspaceFilter).toHaveAttribute('aria-expanded', 'false')
    await expect(workspaceFilter).toBeFocused()
    await expect(page.getByRole('link', { name: /Studio tools/ })).toBeVisible()
    await page.getByRole('link', { name: /Patchbay connections\.list Built-in/ }).click()
    await expect(page.getByRole('heading', { name: 'Patchbay', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Manage clients' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Copy inventory prompt' })).toBeVisible()
    const builtInNav = page.getByRole('navigation', { name: 'Patchbay navigation' })
    await expect(builtInNav.getByRole('link')).toHaveText(['Overview', 'Tools'])
    await builtInNav.getByRole('link', { name: 'Tools' }).click()
    const builtInTools = page.getByRole('region', { name: 'Tools', exact: true })
    await expect(builtInTools).toBeVisible()
    await page.reload()
    await expect(builtInTools.getByRole('heading', { level: 2 })).toHaveText(
      postgres ? ['connections.list'] : ['connections.list', 'skills.list', 'skills.get'],
    )
    await expect(
      builtInTools.getByRole('table', { name: 'connections.list inputs' }),
    ).toContainText('cursor')
    await page
      .getByRole('navigation', { name: 'breadcrumb', exact: true })
      .getByRole('link', { name: 'Connections', exact: true })
      .click()
    await page.setViewportSize({ width: 1920, height: 900 })
    await navigation.getByRole('link', { name: 'Clients' }).click()
    const clientsHeading = page.getByRole('heading', { name: 'Clients', exact: true })
    await expect(clientsHeading).toBeVisible()
    await expect(page.getByRole('heading', { name: 'MCP URL' })).toBeVisible()
    await expect(page.getByText('No client authorizations yet')).toBeVisible()
    const clientsBox = await clientsHeading.boundingBox()
    const serverRead = '**/_serverFn/**'
    const pendingActivity = page.waitForRequest(serverRead)
    let releaseActivity = () => {}
    const heldActivity = new Promise<void>((resolve) => {
      releaseActivity = resolve
    })
    await page.route(
      serverRead,
      async (route) => {
        await heldActivity
        await route.continue()
      },
      { times: 1 },
    )
    await navigation.getByRole('link', { name: 'Activity' }).click()
    const activityRead = await pendingActivity
    try {
      await expect(clientsHeading).toBeVisible()
      expect((await clientsHeading.boundingBox())?.x).toBe(clientsBox?.x)
      await expect(connectionBreadcrumb.locator('[aria-current="page"]')).toHaveText('Clients')
    } finally {
      releaseActivity()
      await activityRead.response()
    }
    const activityHeading = page.getByRole('heading', { name: 'Activity', exact: true })
    await expect(activityHeading).toBeVisible()
    expect((await activityHeading.boundingBox())?.x).toBeLessThan(clientsBox?.x ?? 0)
    await expect(workspaceFilter).toHaveText(/^All workspaces/)
  } finally {
    await github.close()
  }
}

test('browse the app library and create a Connection across workspaces', async ({
  installation,
  page,
}) => {
  await browseWorkspaceLibrary(installation, page, false)
})
postgresTest(
  'browse the app library and create a PostgreSQL Connection across workspaces',
  async ({ installation, page }) => {
    postgresTest.skip(!postgresBin, 'PostgreSQL binaries are required.')
    await browseWorkspaceLibrary(installation, page, true)
  },
)
test('the Workspace directory opens a new Shared Workspace as its Workspace Owner', async ({
  installation,
  page,
  context,
}) => {
  const code = await issueSetup(installation)
  const github = await githubFixture(installation.url)
  try {
    await github.intercept(context)
    const server = installation.launch(
      serveArguments(installation),
      false,
      undefined,
      github.environment,
    )
    await server.ready()
    await reachConfirmation(page, installation.url, code)
    await page.getByRole('button', { name: 'Confirm Installation Operator' }).click()
    await visitPersonalWorkspace(page)
    const personal = page.url()

    const directory = page.getByRole('main')
    const shared = await createSharedWorkspace(page, 'Studio')
    await expect(
      page.locator('[data-slot="badge"]').filter({ hasText: 'Workspace Owner' }),
    ).toBeVisible()
    expect(shared).not.toBe(personal)
    await expect(
      page
        .getByRole('navigation', { name: 'Main navigation' })
        .getByRole('link', { name: 'Workspaces' }),
    ).toHaveAttribute('aria-current', 'page')
    await visitPersonalWorkspace(page)
    await expect(page).toHaveURL(personal)
    await expect(page.getByText(operator.email, { exact: true })).toBeVisible()
    await visitWorkspaceDirectory(page)
    await directory.getByRole('link', { name: 'Studio' }).click()
    await expect(page).toHaveURL(shared)

    const sharedNamesake = await createSharedWorkspace(page, 'Personal Workspace')
    expect(sharedNamesake).not.toBe(personal)
    const namesakeHeading = page.getByRole('heading', {
      name: 'Personal Workspace',
      exact: true,
    })
    await expect(namesakeHeading).toHaveAccessibleDescription('Shared')
    await visitWorkspaceDirectory(page)
    const sharedLink = directory.getByRole('link', {
      name: 'Personal Workspace (Shared)',
      exact: true,
    })
    const personalLink = directory.getByRole('link', {
      name: 'Personal Workspace (Personal)',
      exact: true,
    })
    await expect(sharedLink).toHaveAttribute('href', new URL(sharedNamesake).pathname)
    await expect(personalLink).toHaveAttribute('href', new URL(personal).pathname)
    await personalLink.click()
    await expect(page).toHaveURL(personal)
    await expect(namesakeHeading).toHaveAccessibleDescription('Personal')
    await visitWorkspaceDirectory(page)
    await sharedLink.click()
    await expect(page).toHaveURL(sharedNamesake)
    await expect(namesakeHeading).toHaveAccessibleDescription('Shared')
  } finally {
    await github.close()
  }
})

test('a Workspace rename keeps the deep link and each tab acts in its own Workspace', async ({
  installation,
  page,
  context,
}) => {
  const code = await issueSetup(installation)
  const github = await githubFixture(installation.url)
  try {
    await github.intercept(context)
    const args = serveArguments(installation)
    const server = installation.launch(args, false, undefined, github.environment)
    await server.ready()
    await reachConfirmation(page, installation.url, code)
    await page.getByRole('button', { name: 'Confirm Installation Operator' }).click()
    await visitPersonalWorkspace(page)
    const personal = page.url()

    const studio = await createSharedWorkspace(page, 'Studio')
    const second = await context.newPage()
    await second.goto(personal)
    await visitPersonalWorkspace(second)
    const workshop = await createSharedWorkspace(second, 'Workshop')
    expect(workshop).not.toBe(studio)

    await page.getByLabel('Workspace name').fill('Studio North')
    await page.getByRole('button', { name: 'Save Workspace name' }).click()
    await expect(page.getByRole('heading', { name: 'Studio North' })).toBeVisible()
    await expect(page).toHaveURL(studio)
    await expect(second).toHaveURL(workshop)
    await second.getByLabel('Workspace name').fill('Workshop South')
    await second.getByRole('button', { name: 'Save Workspace name' }).click()
    await expect(second.getByRole('heading', { name: 'Workshop South' })).toBeVisible()
    await expect(second).toHaveURL(workshop)

    await server.stop()
    const restarted = installation.launch(args, false, undefined, github.environment)
    await restarted.ready()
    await Promise.all([page.reload(), second.reload()])
    await expect(page).toHaveURL(studio)
    await expect(page.getByRole('heading', { name: 'Studio North' })).toBeVisible()
    await expect(
      page.locator('[data-slot="badge"]').filter({ hasText: 'Workspace Owner' }),
    ).toBeVisible()
    await expect(second).toHaveURL(workshop)
    await expect(second.getByRole('heading', { name: 'Workshop South' })).toBeVisible()
    await visitWorkspaceDirectory(second)
    await expect(second.getByRole('link', { name: 'Studio North' })).toHaveAttribute(
      'href',
      new URL(studio).pathname,
    )
    await second.getByRole('link', { name: 'Personal Workspace' }).click()
    await expect(second).toHaveURL(personal)
    await expect(page).toHaveURL(studio)
  } finally {
    await github.close()
  }
})

test('Workspace routes and public operations enforce current membership independently of installation authority', async ({
  installation,
  browser,
  page,
  context,
}) => {
  const code = await issueSetup(installation)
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
  const { url } = installation
  const github = await githubFixture(url)
  const otherContext = await browser.newContext()
  try {
    await github.intercept(context)
    await github.intercept(otherContext)
    const server = installation.launch(
      serveArguments(installation),
      false,
      undefined,
      github.environment,
    )
    await server.ready()
    await reachConfirmation(page, url, code)
    await page.getByRole('button', { name: 'Confirm Installation Operator' }).click()
    await visitPersonalWorkspace(page)
    const personal = page.url()
    const studio = await createSharedWorkspace(page, 'Private Studio')
    const { id } = workspaceIdSchema.parse({
      id: new URL(studio).pathname.split('/').at(-1),
    })
    const endpoint = `${url}/api/workspaces/${id}`
    const headers = browserHeaders(url)

    const studioResponse = await page.request.get(endpoint)
    expect(studioResponse.status()).toBe(200)
    expect(await studioResponse.json()).toEqual({
      id,
      kind: 'shared',
      name: 'Private Studio',
      shortcutPrefix: 'private-studio',
      role: 'owner',
    })
    expect(
      (
        await page.request.get(endpoint, {
          headers: { Authorization: 'Bearer fixture-installation-credential' },
        })
      ).status(),
    ).toBe(401)

    github.select(friend)
    const outsider = await otherContext.newPage()
    await githubSignIn(outsider, url)
    await visitPersonalWorkspace(outsider)
    await expect(outsider.getByText(friend.email, { exact: true })).toBeVisible()
    const otherPersonal = outsider.url()
    const created = await outsider.request.post(`${url}/api/workspaces`, {
      headers,
      data: { name: 'Friend Workspace' },
    })
    expect(created.status()).toBe(201)
    const own: unknown = await created.json()
    expect(own).toMatchObject({ name: 'Friend Workspace', role: 'owner' })
    const { id: ownId } = workspaceIdSchema.parse(own)
    const ownEndpoint = `${url}/api/workspaces/${ownId}`
    const changed = await outsider.request.patch(ownEndpoint, {
      headers,
      data: { id, name: 'Friend Studio' },
    })
    expect(changed.status()).toBe(200)
    expect(await changed.json()).toMatchObject({
      id: ownId,
      name: 'Friend Studio',
    })

    const list = await outsider.request.get(`${url}/api/workspaces`)
    expect(list.status()).toBe(200)
    expect(await list.json()).toEqual({
      personal: {
        id: new URL(otherPersonal).pathname.split('/').at(-1),
        kind: 'personal',
        name: 'Personal Workspace',
        shortcutPrefix: 'personal',
      },
      shared: [
        { id: ownId, name: 'Friend Studio', role: 'owner', shortcutPrefix: 'friend-workspace' },
      ],
    })
    const direct = await outsider.goto(studio)
    expect(direct?.status()).toBe(404)
    await expect(outsider.getByRole('heading', { name: 'Workspace not found' })).toBeVisible()
    await visitWorkspaceDirectory(outsider)
    await expect(outsider.getByRole('link', { name: 'Friend Studio' })).toBeVisible()
    await expect(outsider.getByText('Private Studio', { exact: true })).toHaveCount(0)
    expect((await outsider.request.get(endpoint)).status()).toBe(404)
    expect(
      (
        await outsider.request.patch(endpoint, {
          headers,
          data: { name: 'Unrelated rename' },
        })
      ).status(),
    ).toBe(404)
    expect((await page.request.get(ownEndpoint)).status()).toBe(404)
    expect(
      (
        await page.request.patch(ownEndpoint, {
          headers,
          data: { name: 'Operator rename' },
        })
      ).status(),
    ).toBe(404)
    expect(
      (
        await page.request.patch(endpoint, {
          headers: { ...headers, Origin: 'https://elsewhere.example' },
          data: { name: 'Cross-origin rename' },
        })
      ).status(),
    ).toBe(403)

    for (const operation of [
      'create',
      'update',
      'set-active',
      'invite-member',
      'update-member-role',
    ]) {
      const raw = await page.request.post(`${url}/api/auth/organization/${operation}`, {
        headers,
        data: {},
      })
      expect(raw.status(), operation).toBe(404)
    }
    const noSession = await browser.newContext()
    try {
      expect((await noSession.request.get(endpoint)).status()).toBe(401)
      expect(
        (
          await noSession.request.post(`${url}/api/workspaces`, {
            headers,
            data: { name: 'Anonymous Workspace' },
          })
        ).status(),
      ).toBe(401)
    } finally {
      await noSession.close()
    }

    await page.getByLabel('Workspace name').fill('Studio One')
    const renameRequest = page.waitForRequest((request) => {
      return request.url().includes('/_serverFn/') && request.method() === 'POST'
    })
    await page.getByRole('button', { name: 'Save Workspace name' }).click()
    const rename = await renameRequest
    await expect(page.getByRole('heading', { name: 'Studio One' })).toBeVisible()
    const rejectedRename = await outsider.request.post(rename.url(), {
      headers: { ...headers, 'x-tsr-serverfn': 'true' },
      data: rename.postData() ?? '',
      maxRedirects: 0,
    })
    expect(rejectedRename.status(), await rejectedRename.text()).toBe(404)

    await page.goto(personal)
    await visitPersonalWorkspace(page)
    const inspectRequest = page.waitForRequest((request) => {
      return (
        request.method() === 'GET' &&
        request.url().includes('/_serverFn/') &&
        request.url().includes(id)
      )
    })
    await visitWorkspaceDirectory(page)
    await page.getByRole('link', { name: 'Studio One' }).click()
    const inspect = await inspectRequest
    await expect(page.getByRole('heading', { name: 'Studio One' })).toBeVisible()
    const mixedAuthority = await page.request.get(inspect.url(), {
      headers: {
        Authorization: 'Bearer fixture-installation-credential',
        Origin: url,
        'x-tsr-serverfn': 'true',
      },
      maxRedirects: 0,
    })
    expect(mixedAuthority.status()).toBe(401)
    const rejectedInspect = await outsider.request.get(inspect.url(), {
      headers: { Origin: url, 'x-tsr-serverfn': 'true' },
      maxRedirects: 0,
    })
    const rejectedBody = await rejectedInspect.text()
    expect(rejectedInspect.status(), rejectedBody).toBe(404)
    expect(rejectedBody).not.toContain('Studio One')

    // The session cookie changes across tabs, while the Workspace URL stays put.
    await context.clearCookies()
    const newLogin = await context.newPage()
    await githubSignIn(newLogin, url)
    await visitPersonalWorkspace(newLogin)
    await expect(newLogin).toHaveURL(otherPersonal)
    await page.getByLabel('Workspace name').fill('Stale tab rename')
    await page.getByRole('button', { name: 'Save Workspace name' }).click()
    await expect(page.getByRole('heading', { name: 'Workspace not found' })).toBeVisible()
    await expect(page.getByText('Studio One', { exact: true })).toHaveCount(0)
  } finally {
    await otherContext.close()
    await github.close()
  }
})

test("denied Workspace navigation drops the previous User's workspace links", async ({
  installation,
  page,
  context,
}) => {
  const code = await issueSetup(installation)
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
  const { url } = installation
  const github = await githubFixture(url)
  let resumePickerRequests = () => {}
  const pickerPaused = new Promise<void>((resume) => {
    resumePickerRequests = resume
  })
  try {
    await github.intercept(context)
    const server = installation.launch(
      serveArguments(installation),
      false,
      undefined,
      github.environment,
    )
    await server.ready()
    await reachConfirmation(page, url, code)
    await page.getByRole('button', { name: 'Confirm Installation Operator' }).click()
    await visitPersonalWorkspace(page)
    const shared = await createSharedWorkspace(page, 'Previous User Studio')
    const directory = page.getByRole('main')

    // Hold the directory refresh to verify that an access denial clears the previous session.
    const listResponse = page.waitForResponse(async (response) => {
      if (!response.ok() || !response.url().includes('/_serverFn/')) {
        return false
      }
      const body = await response.text()
      return body.includes('Previous User Studio') && body.includes('capabilities')
    })
    await visitWorkspaceDirectory(page)
    const listUrl = (await listResponse).url()
    await expect(directory.getByRole('link', { name: 'Previous User Studio' })).toBeVisible()
    await page.route(listUrl, async (route) => {
      await pickerPaused
      await route.continue()
    })

    await context.clearCookies()
    github.select(friend)
    const sibling = await context.newPage()
    await githubSignIn(sibling, url)
    await visitPersonalWorkspace(sibling)
    await expect(sibling.getByText(friend.email, { exact: true })).toBeVisible()
    const friendPersonal = sibling.url()
    const created = await sibling.request.post(`${url}/api/workspaces`, {
      headers: browserHeaders(url),
      data: { name: 'Current User Studio' },
    })
    expect(created.status()).toBe(201)

    await directory.getByRole('link', { name: 'Previous User Studio' }).click()
    await expect(page).toHaveURL(shared)
    await expect(page.getByRole('heading', { name: 'Workspace not found' })).toBeVisible()
    await expect(page.getByText('Previous User Studio')).toHaveCount(0)
    resumePickerRequests()
    await visitWorkspaceDirectory(page)
    await expect(directory.getByRole('link', { name: 'Personal Workspace' })).toHaveAttribute(
      'href',
      new URL(friendPersonal).pathname,
    )
    await expect(directory.getByRole('link', { name: 'Current User Studio' })).toBeVisible()
  } finally {
    resumePickerRequests()
    await github.close()
  }
})

test('an unavailable Workspace lookup keeps navigation and offers retry', async ({
  installation,
  page,
  context,
}) => {
  const code = await issueSetup(installation)
  const { url } = installation
  const github = await githubFixture(url)
  try {
    await github.intercept(context)
    const server = installation.launch(
      serveArguments(installation),
      false,
      undefined,
      github.environment,
    )
    await server.ready()
    await reachConfirmation(page, url, code)
    await page.getByRole('button', { name: 'Confirm Installation Operator' }).click()
    await visitPersonalWorkspace(page)
    const personal = page.url()
    const studio = await createSharedWorkspace(page, 'Studio')
    const { id } = workspaceIdSchema.parse({
      id: new URL(studio).pathname.split('/').at(-1),
    })

    const directory = page.getByRole('main')
    await visitWorkspaceDirectory(page)
    const personalLink = directory.getByRole('link', {
      name: 'Personal Workspace',
    })
    await personalLink.click()
    await expect(page).toHaveURL(personal)
    const inspect = (request: URL) => {
      return request.pathname.startsWith('/_serverFn/') && request.search.includes(id)
    }
    await page.route(inspect, (route) => route.abort())
    await visitWorkspaceDirectory(page)
    await directory.getByRole('link', { name: 'Studio' }).click()
    const alert = page.getByRole('alert')
    await expect(alert).toContainText('Workspace could not be loaded')
    await expect(
      page
        .getByRole('navigation', { name: 'Main navigation' })
        .getByRole('link', { name: 'Workspaces' }),
    ).toBeVisible()
    await page.unroute(inspect)
    await alert.getByRole('button', { name: 'Retry' }).click()
    await expect(page.getByRole('heading', { name: 'Studio' })).toBeVisible()
    await expect(page).toHaveURL(studio)
  } finally {
    await github.close()
  }
})

test('a non-JSON setup response shows safe feedback and retains the form input', async ({
  installation,
  page,
}) => {
  const code = await issueSetup(installation)
  const github = await githubFixture(installation.url)
  try {
    const server = installation.launch(
      serveArguments(installation),
      false,
      undefined,
      github.environment,
    )
    await server.ready()
    await page.route('**/api/identity/setup', (route) => {
      return route.fulfill({
        status: 413,
        contentType: 'text/plain',
        body: 'Proxy response details',
      })
    })
    await page.goto(`${installation.url}/setup`)
    const input = page.getByLabel('Setup code', { exact: true })
    await input.fill(code)
    await page.getByRole('button', { name: 'Continue with GitHub' }).click()
    await expect(page.getByRole('alert')).toContainText('The request is too large')
    await expect(page.getByRole('alert')).not.toContainText('Proxy response')
    await expect(input).toHaveValue(code)
  } finally {
    await github.close()
  }
})

test('failed private setup delivery preserves the previous code and its browser continuation', async ({
  installation,
  page,
  context,
}) => {
  const code = await issueSetup(installation)
  const github = await githubFixture(installation.url)
  try {
    await github.intercept(context)
    const args = serveArguments(installation)
    const server = installation.launch(args, false, undefined, github.environment)
    await server.ready()
    await reachConfirmation(page, installation.url, code)
    await server.stop()

    const preload = join(installation.directory, 'setup-delivery-fault.mjs')
    const marker = join(installation.directory, 'observed-delivery-fault')
    const output = join(installation.directory, 'failed-output')
    await writeFile(
      preload,
      `import fs from "node:fs/promises";
import { writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
const phase = process.env.PATCHBAY_TEST_SETUP_DELIVERY_FAILURE;
function fault() {
  writeFileSync(${JSON.stringify(marker)}, phase);
  return Object.assign(new Error("private delivery fault canary"), { code: "EIO" });
}
const open = fs.open;
fs.open = async (...args) => {
  const file = await open(...args);
  if (args[0] === ${JSON.stringify(output)} + "-" + phase && phase !== "terminal") {
    file[phase] = async () => { throw fault(); };
  }
  return file;
};
syncBuiltinESMExports();
if (phase === "terminal") {
  const stdout = process.stdout;
  Object.defineProperty(stdout, "isTTY", { value: true });
  const write = stdout.write;
  stdout.write = function(chunk, ...args) {
    if (!String(chunk).startsWith("Private setup code")) {
      return write.call(this, chunk, ...args);
    }
    const error = fault();
    const callback = args.find((argument) => typeof argument === "function");
    if (!callback) throw error;
    process.nextTick(callback, error);
    return false;
  };
}`,
    )
    for (const phase of ['writeFile', 'sync', 'terminal']) {
      const failed = await installation
        .launch(
          [
            'operator',
            'setup',
            '--data-dir',
            installation.dataDir,
            ...(phase === 'terminal' ? [] : ['--output', `${output}-${phase}`, '--json']),
          ],
          false,
          undefined,
          {
            NODE_OPTIONS: `--import ${preload}`,
            PATCHBAY_TEST_SETUP_DELIVERY_FAILURE: phase,
          },
        )
        .result()
      expect(failed.code).toBe(1)
      expect(JSON.parse(failed.stderr).error.code).toBe('SETUP_OUTPUT_FAILED')
      const observed = await readFile(marker, 'utf8')
      expect(observed).toBe(phase)
      expect(failed.stdout + failed.stderr).not.toContain('private delivery fault canary')
    }

    const restarted = installation.launch(args, false, undefined, github.environment)
    await restarted.ready()
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Confirm Installation Operator' })).toBeVisible()

    const admitted = await fetch(`${installation.url}/api/identity/setup`, {
      method: 'POST',
      headers: browserHeaders(installation.url),
      body: JSON.stringify({ code }),
    })
    expect(admitted.status).toBe(200)
    await admitted.body?.cancel()
    const confirmed = await submitConfirmation(page.request, installation.url, operator.id)
    expect(confirmed.status()).toBe(200)
  } finally {
    await github.close()
  }
})

test('GitHub email endpoint failures preserve known sign-in and deny first-time signup', async ({
  installation,
  page,
  context,
}) => {
  test.setTimeout(45_000)
  const code = await issueSetup(installation)
  const github = await githubFixture(installation.url)
  try {
    await github.intercept(context)
    const { url } = installation
    const args = serveArguments(installation)
    const server = installation.launch(args, false, undefined, github.environment)
    await server.ready()
    await reachConfirmation(page, url, code)
    await page.getByRole('button', { name: 'Confirm Installation Operator' }).click()
    await visitPersonalWorkspace(page)
    await expect(page).toHaveURL(/\/workspaces\/[0-9a-f-]{36}$/)
    const workspace = page.url()
    const failures = ['network', 'json'] as const
    for (const emailFailure of failures) {
      await signOutAccount(page)
      await expect(page).toHaveURL(`${url}/login`)
      github.select({ ...operator, login: 'octocat-renamed', emailFailure })
      await githubSignIn(page, url)
      await visitPersonalWorkspace(page)
      await expect(page).toHaveURL(workspace)
      await expect(page.getByText('@octocat-renamed', { exact: true })).toBeVisible()
    }

    await signOutAccount(page)
    await expect(page).toHaveURL(`${url}/login`)
    await server.stop()
    const setting = await installation
      .launch(['operator', 'signup', '--data-dir', installation.dataDir, '--public-signup', 'on'])
      .result()
    expect(setting.code, setting.stderr).toBe(0)
    const restarted = installation.launch(args, false, undefined, github.environment)
    await restarted.ready()
    for (const emailFailure of failures) {
      github.select({ ...friend, emailFailure })
      await githubSignIn(page, url)
      await expect(page.getByRole('alert')).toContainText('GitHub sign-in could not be completed')
      await page.goto(`${url}/workspaces`)
      await expect(page).toHaveURL(`${url}/login`)
    }

    github.select(friend)
    await githubSignIn(page, url)
    await visitPersonalWorkspace(page)
    await expect(page).toHaveURL(/\/workspaces\/[0-9a-f-]{36}$/)
    expect(page.url()).not.toBe(workspace)
  } finally {
    await github.close()
  }
})

test('legacy Start setup leaves the collaborative proof-attempt budget available', async ({
  installation,
  page,
  context,
}) => {
  const owner = await createInstallation()
  const github = await githubFixture(installation.url)
  try {
    await owner.bootstrapOwner('owner-proof')
    const ownerServer = owner.serve(['--origin', owner.url])
    await ownerServer.ready()
    await page.goto(`${owner.url}/setup`)
    await page.getByLabel('Setup code', { exact: true }).fill('wrong-code')
    await page.getByLabel('Email', { exact: true }).fill('owner@example.test')
    await page.getByLabel('Password', { exact: true }).fill('Owner fixture password.')
    const sent = page.waitForRequest((request) => {
      return request.url().includes('/_serverFn/') && request.method() === 'POST'
    })
    await page.getByRole('button', { name: 'Create Owner' }).click()
    const original = await sent
    const originalBody = original.postData()

    if (!originalBody) {
      throw new Error('Expected the legacy Start setup request body.')
    }

    await expect(page.getByRole('alert')).toContainText('invalid or expired')
    await ownerServer.stop()

    const code = await issueSetup(installation)
    const args = serveArguments(installation)
    const server = installation.launch(args, false, undefined, github.environment)
    await server.ready()
    const headers = await original.allHeaders()
    const { url } = installation
    const destination = new URL(original.url())
    destination.host = new URL(url).host
    for (let attempt = 0; attempt < 10; attempt++) {
      const response = await httpRequest(destination.href, {
        method: 'POST',
        headers: { ...headers, host: destination.host, origin: url },
        body: originalBody,
      })
      expect(response.status).toBe(403)
      const failure = await response.text()
      expect(failure).toContain('FORBIDDEN')
    }

    await github.intercept(context)
    await reachConfirmation(page, url, code)
    const confirmed = await submitConfirmation(page.request, url, operator.id)
    expect(confirmed.status()).toBe(200)
  } finally {
    await owner.dispose()
    await github.close()
  }
})

test('private CLI proof links GitHub and returns to the same Personal Workspace after restart', async ({
  installation,
  page,
  context,
}) => {
  await verifyOperatorRestart(installation, page, context)
})

postgresTest.describe('PostgreSQL collaborative installation', () => {
  postgresTest.skip(
    !postgresBin,
    'Set PATCHBAY_TEST_POSTGRES_BIN to run against disposable PostgreSQL.',
  )
  postgresTest.describe.configure({ timeout: 60_000 })

  postgresTest(
    'closed hosted signup admits the configured app owner and invited recipients across app processes',
    async ({ database, installation, browser, context }) => {
      const other = await createInstallation()
      const secondContext = await browser.newContext()
      const first = {
        session: context,
        app: installation,
        github: await githubFixture(installation.url),
      }
      const second = { session: secondContext, app: other, github: await githubFixture(other.url) }
      const actors = [first, second]
      async function callbackFor(
        { session, app, github }: (typeof actors)[number],
        invitationId?: string,
      ) {
        const operation = invitationId ? 'invitation' : 'login'
        const start = await session.request.post(`${app.url}/api/identity/${operation}`, {
          headers: browserHeaders(app.url),
          data: invitationId ? { invitationId } : {},
        })
        expect(start.ok()).toBe(true)
        const body: unknown = await start.json()
        const authorization = githubAuthorizationSchema.parse(body)
        const response = await github.authorize(new URL(authorization.url))
        const callback = response.headers.get('location')
        if (!callback) {
          throw new Error('Expected GitHub to redirect to the dashboard callback.')
        }
        return callback
      }
      try {
        await Promise.all(
          actors.map(({ app, github }) => {
            const server = app.launch(serveArguments(app), false, undefined, {
              ...github.environment,
              DATABASE_URL: database.url,
              AUTH_SECRET: 'test-only-first-hosted-signup-race',
              PATCHBAY_APP_OWNER_GITHUB_ID: '777',
              ALLOW_SIGNUP: 'false',
            })
            return server.ready()
          }),
        )
        first.github.select(operator)
        const closed = await first.session.request.get(await callbackFor(first), {
          maxRedirects: 0,
        })
        expect(closed.headers().location).toBe('/login?github=signup-closed')
        second.github.select({ id: 777, login: 'app-owner', email: 'app-owner@example.test' })
        const owner = await second.session.request.get(await callbackFor(second), {
          maxRedirects: 0,
        })
        expect(owner.headers().location).toBe('/connections')
        const invite = await second.session.request.post(
          `${second.app.url}/api/identity/account-invitations`,
          {
            headers: browserHeaders(second.app.url),
            data: { email: operator.email.toUpperCase() },
          },
        )
        expect(invite.ok(), await invite.text()).toBe(true)
        const { invitationId, email } = await invite.json()
        expect(email).toBe(operator.email)
        expect(invitationId).toMatch(/^[a-f0-9-]{36}$/)
        const inviteFailure = `/invitations/${invitationId}?github=failed`
        const stillClosed = await first.session.request.get(await callbackFor(first), {
          maxRedirects: 0,
        })
        expect(stillClosed.headers().location).toBe('/login?github=signup-closed')

        first.github.select({ ...operator, verified: false })
        const unverified = await first.session.request.get(await callbackFor(first, invitationId), {
          maxRedirects: 0,
        })
        expect(unverified.headers().location).toBe(inviteFailure)
        first.github.select(operator)
        await database.execute(
          'ALTER TABLE workspace ADD CONSTRAINT fixture_reject_workspace CHECK (personal_owner_id IS NULL) NOT VALID',
        )
        const failedRegistration = await first.session.request.get(
          await callbackFor(first, invitationId),
          {
            maxRedirects: 0,
          },
        )
        expect(failedRegistration.headers().location).toBe(inviteFailure)
        await database.execute('ALTER TABLE workspace DROP CONSTRAINT fixture_reject_workspace')
        second.github.select(friend)
        const attempts = await Promise.all(
          actors.map(async (actor) => ({
            actor,
            callback: await callbackFor(actor, invitationId),
          })),
        )
        const results = await Promise.all(
          attempts.map(async ({ actor, callback }) => {
            const response = await actor.session.request.get(callback, { maxRedirects: 0 })
            return { actor, location: response.headers().location }
          }),
        )
        expect(results.map((result) => result.location)).toEqual(['/connections', inviteFailure])
        const ownerPage = await second.session.newPage()
        await ownerPage.goto(`${second.app.url}/profile`)
        const history = ownerPage.getByRole('table', { name: 'Account invitations' })
        const used = history.getByRole('row').filter({ hasText: operator.email })
        await expect(used.getByText('Used', { exact: true })).toBeVisible()
        await expect(used.getByRole('cell').nth(-2).locator('time')).toHaveAttribute(
          'datetime',
          /^20/,
        )
        const reused = await first.session.request.post(
          `${first.app.url}/api/identity/invitation`,
          {
            headers: browserHeaders(first.app.url),
            data: { invitationId },
          },
        )
        expect(reused.status()).toBe(404)
        const forbidden = await first.session.request.post(
          `${first.app.url}/api/identity/account-invitations`,
          {
            headers: browserHeaders(first.app.url),
            data: { email: friend.email },
          },
        )
        expect(forbidden.status()).toBe(403)
        for (const { actor } of results) {
          const returning = await actor.session.request.get(await callbackFor(actor), {
            maxRedirects: 0,
          })
          expect(returning.headers().location).toBe(
            actor === first ? '/connections' : '/login?github=signup-closed',
          )
        }
        const sender = await first.session.newPage()
        await sender.goto(`${first.app.url}/workspaces`)
        await sender.getByRole('link', { name: 'Create Shared Workspace' }).click()
        await sender.getByLabel('Workspace name').fill('Invited Studio')
        await sender.getByRole('button', { name: 'Create Shared Workspace' }).click()
        await sender.getByRole('button', { name: 'Invite member' }).click()
        await sender.getByLabel('Recipient email').fill(friend.email)
        await sender.getByRole('button', { name: 'Create invitation' }).click()
        const link = sender.getByRole('textbox', { name: 'Invitation link' })
        await expect(link).toHaveValue(/\/invitations\//)
        const invitation = await link.inputValue()
        const guestContext = await browser.newContext()
        try {
          await first.github.intercept(guestContext)
          first.github.select(friend)
          const guest = await guestContext.newPage()
          await guest.goto(invitation)
          await database.execute(
            "ALTER TABLE collaborative_member ADD CONSTRAINT fixture_reject_member CHECK (role <> 'member') NOT VALID",
          )
          await guest.getByRole('button', { name: 'Continue with GitHub' }).click()
          await expect(guest.getByRole('alert')).toBeVisible()
          await database.execute(
            'ALTER TABLE collaborative_member DROP CONSTRAINT fixture_reject_member',
          )
          await guest.goto(invitation)
          await guest.getByRole('button', { name: 'Continue with GitHub' }).click()
          await expect(guest.getByRole('heading', { name: 'Invited Studio' })).toBeVisible()
          await expect(
            guest.locator('[data-slot="badge"]').filter({ hasText: 'Workspace Member' }),
          ).toBeVisible()
          await guest.goto(invitation)
          await expect(guest.getByRole('heading', { name: 'Invitation unavailable' })).toBeVisible()
        } finally {
          await guestContext.close()
        }
      } finally {
        await Promise.all(actors.map(({ github }) => github.close()))
        await secondContext.close()
        await other.dispose()
      }
    },
  )

  postgresTest(
    'hosted GitHub signup opens a Personal Workspace without an operator and can be closed per environment',
    async ({ database, installation, page, context }) => {
      const github = await githubFixture(installation.url)
      const env = {
        ...github.environment,
        DATABASE_URL: database.url,
        AUTH_SECRET: 'test-only-hosted-signup-and-session-secret',
      }
      const args = serveArguments(installation)
      const origin = installation.url
      try {
        const invalid = await installation
          .launch(args, false, undefined, { ...env, SIGNUPS_ENABLED: 'yes' })
          .result()
        expect(invalid.code).not.toBe(0)
        expect(invalid.stderr).toContain('SIGNUPS_ENABLED')
        const conflicting = await installation
          .launch(args, false, undefined, {
            ...env,
            SIGNUPS_ENABLED: 'true',
            ALLOW_SIGNUP: 'false',
          })
          .result()
        expect(conflicting.code).not.toBe(0)
        expect(conflicting.stderr).toContain('must agree')
        await github.intercept(context)
        const open = installation.launch(args, false, undefined, {
          ...env,
          ALLOW_SIGNUP: 'true',
        })
        await open.ready()
        expect(await installation.status()).toMatchObject({ setup: 'not-applicable' })
        const status = await installation.launch(['status', '--url', origin]).result()
        expect(status.stdout).toContain('Ready')
        expect(status.stdout).not.toContain('Operator')
        for (const path of ['/', '/setup', '/setup/confirm', '/recovery', '/recovery/confirm']) {
          await page.goto(`${origin}${path}`)
          await expect(page).toHaveURL(`${origin}/login`)
        }
        await expect(page.getByText('Sign in or create an account with GitHub.')).toBeVisible()
        await page.getByRole('button', { name: 'Continue with GitHub' }).click()
        await expect(page).toHaveURL(`${origin}/connections`)
        await page.goto(`${origin}/profile`)
        await expect(page.getByText(operator.email)).toBeVisible()
        await expect(page.getByText('Installation Operator')).toHaveCount(0)
        for (const path of ['/', '/login']) {
          await page.goto(`${origin}${path}`)
          await expect(page).toHaveURL(`${origin}/connections`)
        }
        const options = { headers: browserHeaders(origin), data: {} }
        expect((await page.request.post(`${origin}/api/identity/setup`, options)).status()).toBe(
          404,
        )
        expect(
          (await page.request.patch(`${origin}/api/installation/public-signup`, options)).status(),
        ).toBe(404)
        await signOutAccount(page)
        await open.stop()
        const closed = installation.launch(args, false, undefined, {
          ...env,
          SIGNUPS_ENABLED: 'false',
        })
        await closed.ready()
        github.select(friend)
        await githubSignIn(page, origin)
        await expect(page.getByRole('alert')).toContainText('Public signup is closed')
        await page.goto(`${origin}/connections`)
        await expect(page).toHaveURL(`${origin}/login`)
        github.select(operator)
        await githubSignIn(page, origin)
        await expect(page).toHaveURL(`${origin}/connections`)
      } finally {
        await github.close()
      }
    },
  )

  postgresTest(
    'two app processes share a database and AUTH_SECRET across worktrees',
    async ({ database, installation, page }) => {
      const other = await createInstallation()
      const github = await githubFixture(installation.url)
      const env = {
        NODE_OPTIONS: github.environment.NODE_OPTIONS,
        PATCHBAY_TEST_GITHUB_ORIGIN: github.environment.PATCHBAY_TEST_GITHUB_ORIGIN,
        GITHUB_CLIENT_ID: github.environment.GITHUB_CLIENT_ID,
        GITHUB_CLIENT_SECRET: github.environment.GITHUB_CLIENT_SECRET,
        DATABASE_URL: database.url,
        AUTH_SECRET: 'test-only-shared-database-and-auth-secret',
      }
      const proof = join(installation.directory, 'setup-code')
      try {
        await github.intercept(page.context())
        const servers = [installation, other].map((app) => {
          return app.launch(serveArguments(app), false, undefined, env)
        })
        await Promise.all(servers.map((server) => server.ready()))
        expect(await installation.status()).toEqual(await other.status())
        const exclusive = await other
          .launch(['operator', 'setup', '--output', proof], false, undefined, env)
          .result()
        expect(exclusive.stderr).toContain('INSTALLATION_BUSY')
        await Promise.all(servers.map((server) => server.stop()))
        const claimed = await installation
          .launch(['operator', 'setup', '--output', proof], false, undefined, env)
          .result()
        expect(claimed.code, claimed.stderr).toBe(0)
        const missing = await other
          .launch(serveArguments(other), false, undefined, { ...env, AUTH_SECRET: '' })
          .result()
        expect(missing.stderr).toContain('AUTH_SECRET')
        const wrong = await other
          .launch(serveArguments(other), false, undefined, {
            ...env,
            AUTH_SECRET: 'another-test-only-database-and-auth-secret',
          })
          .result()
        expect(wrong.stderr).toContain('KEY_UNAVAILABLE')
        const first = installation.launch(serveArguments(installation), false, undefined, env)
        const second = other.launch(serveArguments(other), false, undefined, env)
        await Promise.all([first.ready(), second.ready()])
        const code = await readFile(proof, 'utf8')
        await reachConfirmation(page, installation.url, code.trim())
        await page.getByRole('button', { name: 'Confirm Installation Operator' }).click()
        await expect(page).toHaveURL(`${installation.url}/connections`)
        await expect
          .poll(async () => {
            const status = await installation.status()
            return status.setup
          })
          .toBe('complete')
        const created = await page.request.post(`${installation.url}/api/workspaces`, {
          headers: browserHeaders(installation.url),
          data: { name: 'Shared across servers' },
        })
        expect(created.status()).toBe(201)
        const directory = await page.request.get(`${other.url}/api/workspaces`)
        expect(directory.status()).toBe(200)
        const workspaces = await directory.json()
        expect(workspaces.shared).toEqual([
          expect.objectContaining({ name: 'Shared across servers' }),
        ])
        await first.stop()
        const remaining = await other.status()
        expect(remaining.setup).toBe('complete')
        await second.stop()
        const archive = join(installation.directory, 'shared.pby')
        const exported = await other
          .launch(
            ['backup', 'export', '--output', archive, '--backup-secret-stdin'],
            false,
            'test-only-backup-passphrase\n',
            env,
          )
          .result()
        expect(exported.code, exported.stderr).toBe(0)
        expect(existsSync(archive)).toBe(true)
        expect(existsSync(installation.dataDir)).toBe(false)
        expect(existsSync(other.dataDir)).toBe(false)
      } finally {
        await other.dispose()
        await github.close()
      }
    },
  )

  postgresTest(
    'keeps dashboard and MCP unavailable until startup has completed',
    async ({ database, installation, page }) => {
      const pause = await pausePostgresOriginRecording(installation.directory)
      const mcpPort = await availableLoopbackPort()
      const mcp = `http://localhost:${mcpPort}`
      const server = installation.launch(
        [
          ...serveArguments(installation),
          '--dev-consumer-oauth',
          '--mcp-origin',
          mcp,
          '--mcp-port',
          String(mcpPort),
        ],
        false,
        undefined,
        { NODE_OPTIONS: pause.nodeOptions },
      )
      const statusUrl = `${installation.url}/api/installation/status`
      const readyUrl = `${installation.url}/health/ready`

      try {
        await expect
          .poll(
            () => {
              if (server.child.exitCode !== null) {
                throw new Error(
                  `Patchbay exited before origin recording: ${server.output().stderr}`,
                )
              }

              return existsSync(pause.reached)
            },
            { timeout: testCommandTimeoutMs },
          )
          .toBe(true)
        const health = await page.request.get(readyUrl)
        expect(health.status()).toBe(503)
        expect(await health.json()).toEqual({ ready: false })
        expect((await page.request.get(`${mcp}/mcp`)).status()).toBe(503)
        const status = await page.request.get(statusUrl, { timeout: 3_000 })
        expect(status.status()).toBe(503)
        expect(await status.json()).toEqual({ ready: false })
        expect((await page.goto(installation.url, { timeout: 3_000 }))?.status()).toBe(503)
        expect((await page.goto(`${installation.url}/setup`, { timeout: 3_000 }))?.status()).toBe(
          503,
        )
      } finally {
        await pause.release()
      }

      await server.ready()
      const snapshot = await installation.status()
      expect(snapshot).toMatchObject({ ready: true, mode: 'collaborative', setup: 'required' })
      const cli = await installation
        .launch(['status', '--url', installation.url, '--json'])
        .result()
      expect(cli.code, cli.stderr).toBe(0)
      expect(JSON.parse(cli.stdout)).toEqual(snapshot)
      await page.goto(installation.url)
      await expect(page).toHaveURL(`${installation.url}/setup`)
      await expect(page.getByRole('heading', { name: 'Claim the installation' })).toBeVisible()
      expect((await page.request.get(`${mcp}/mcp`)).status()).toBe(401)

      await database.stop()
      const lost = await server.result()
      expect(lost.code, lost.stderr).toBe(1)
      expect(lost.stderr).toContain('"code":"POSTGRES_UNAVAILABLE"')
      await expect(fetch(statusUrl)).rejects.toThrow()
      await expect(fetch(readyUrl)).rejects.toThrow()
      await expect(fetch(installation.url)).rejects.toThrow()
      await expect(fetch(`${mcp}/mcp`)).rejects.toThrow()
    },
  )

  postgresTest(
    'interruption after migration SQL recovers the same installation identity',
    async ({ installation }) => {
      const fault = await interruptPostgresIdentityInsert(installation.directory)
      const github = await githubFixture(installation.url)
      try {
        const args = serveArguments(installation)
        const interrupted = await installation
          .launch(args, false, undefined, {
            ...github.environment,
            NODE_OPTIONS: `${github.environment.NODE_OPTIONS ?? ''} ${fault.nodeOptions}`,
          })
          .result()
        expect(interrupted.code).toBe(1)
        expect(await readFile(fault.reached, 'utf8')).toBe('interrupted')
        const publicationPath = join(installation.dataDir, 'installation-state.json')
        const initializingText = await readFile(publicationPath, 'utf8')
        const initializing: unknown = JSON.parse(initializingText)
        expect(initializing).toMatchObject({ phase: 'initializing', storage: 'postgresql' })
        const identity = installationStatusSchema
          .pick({ installationId: true, createdAt: true })
          .parse(initializing)

        const recovered = installation.launch(args, false, undefined, github.environment)
        await recovered.ready()
        const status = await installation.status()
        expect(status).toMatchObject({
          ...identity,
          setup: 'required',
        })
        const publishedText = await readFile(publicationPath, 'utf8')
        expect(JSON.parse(publishedText)).toMatchObject({
          phase: 'published',
        })
        await recovered.stop()

        const restarted = installation.launch(args, false, undefined, github.environment)
        await restarted.ready()
        expect(await installation.status()).toEqual(status)
      } finally {
        await github.close()
      }
    },
  )

  postgresTest(
    'private CLI proof links GitHub and retains the Personal Workspace after restart',
    async ({ installation, page, context }) => {
      await verifyOperatorRestart(installation, page, context, 'postgresql')
    },
  )

  postgresTest(
    'setup rejects another browser and commits only one racing confirmation',
    async ({ installation, browser, page, context }) => {
      await verifyOperatorConfirmationRace(installation, browser, page, context)
    },
  )

  postgresTest(
    'a failed GitHub account insert rolls back registration and the Personal Workspace',
    async ({ database, installation, page, context }) => {
      const code = await issueSetup(installation)
      const github = await githubFixture(installation.url)
      try {
        await github.intercept(context)
        await installation
          .launch(serveArguments(installation), false, undefined, github.environment)
          .ready()
        // Force the account insert to fail after Better Auth creates the User and the hook creates the Workspace.
        await database.execute(
          'ALTER TABLE collaborative_account ADD CONSTRAINT fixture_reject_account CHECK (false)',
        )
        await page.goto(`${installation.url}/setup`)
        await page.getByLabel('Setup code', { exact: true }).fill(code)
        await page.getByRole('button', { name: 'Continue with GitHub' }).click()
        await expect(page).toHaveURL(`${installation.url}/setup?github=failed`)
        expect((await installation.status()).setup).toBe('required')
        expect((await page.request.get(`${installation.url}/api/workspaces`)).status()).toBe(401)

        await database.execute(
          'ALTER TABLE collaborative_account DROP CONSTRAINT fixture_reject_account',
        )
        await reachConfirmation(page, installation.url, code)
        await page.getByRole('button', { name: 'Confirm Installation Operator' }).click()
        await visitPersonalWorkspace(page)
        await expect(page.getByText('Installation Operator', { exact: true })).toBeVisible()
      } finally {
        await github.close()
      }
    },
  )

  postgresTest(
    'requires matching local custody, owns one database session, and stops on ownership loss',
    async ({ database, installation }) => {
      const github = await githubFixture(installation.url)
      const alternate = await createInstallation()
      try {
        const args = serveArguments(installation)
        const server = installation.launch(args, false, undefined, github.environment)
        await server.ready()
        const original = await installation.status()
        expect(original.setup).toBe('required')

        const otherServer = alternate.launch(serveArguments(alternate), false, undefined, {
          ...github.environment,
          PATCHBAY_DATABASE_URL: database.url,
        })
        await expectCliError(otherServer, 'INSTALLATION_BUSY')
        const proof = join(alternate.directory, 'proof')
        const setup = [
          'operator',
          'setup',
          '--data-dir',
          alternate.dataDir,
          '--output',
          proof,
          '--json',
        ]
        await expectCliError(installation.launch(setup), 'INSTALLATION_BUSY')
        await expect(stat(proof)).rejects.toMatchObject({ code: 'ENOENT' })
        expect((await fetch(`${installation.url}/mcp`)).status).toBe(404)
        const encryptedBackup = join(installation.directory, 'live-backup.pby')
        const exportWhileServing = installation.launch(
          [
            'backup',
            'export',
            '--data-dir',
            installation.dataDir,
            '--output',
            encryptedBackup,
            '--backup-secret-stdin',
          ],
          false,
          'fixture backup passphrase',
        )
        await expectCliError(exportWhileServing, 'INSTALLATION_BUSY')
        await expect(stat(encryptedBackup)).rejects.toMatchObject({ code: 'ENOENT' })
        await server.stop()

        const key = join(installation.dataDir, 'installation.key')
        await rename(key, `${key}.retained`)
        await expectCliError(
          installation.launch(args, false, undefined, github.environment),
          'KEY_UNAVAILABLE',
        )
        await expect(stat(key)).rejects.toMatchObject({ code: 'ENOENT' })
        await rename(`${key}.retained`, key)
        await expectCliError(
          alternate.launch(args, false, undefined, github.environment),
          'STATE_INCOMPLETE',
        )
        await expect(stat(join(installation.dataDir, 'patchbay.sqlite'))).rejects.toMatchObject({
          code: 'ENOENT',
        })

        await database.execute('CREATE DATABASE wrong_installation')
        const wrongDatabase = new URL(database.url)
        wrongDatabase.pathname = '/wrong_installation'
        await expectCliError(
          installation.launch(args, false, undefined, {
            ...github.environment,
            PATCHBAY_DATABASE_URL: wrongDatabase.href,
          }),
          'STATE_INCOMPLETE',
        )

        await database.execute(`
          ALTER TABLE installation ADD COLUMN fixture_saved_epoch text;
          UPDATE installation SET fixture_saved_epoch = authority_epoch, authority_epoch = repeat('0', 64);
        `)
        await expectCliError(
          installation.launch(args, false, undefined, github.environment),
          'STATE_INCOMPATIBLE',
        )
        await database.execute(`
          UPDATE installation SET authority_epoch = fixture_saved_epoch;
          ALTER TABLE installation DROP COLUMN fixture_saved_epoch;
        `)

        const restarted = installation.launch(args, false, undefined, github.environment)
        await restarted.ready()
        expect(await installation.status()).toEqual(original)
        await database.stop()
        await expectCliError(restarted, 'POSTGRES_UNAVAILABLE')
        await expect(fetch(`${installation.url}/health/ready`)).rejects.toThrow()
      } finally {
        await alternate.dispose()
        await github.close()
      }
    },
  )
})

async function expectCliError(command: ReturnType<Installation['launch']>, code: string) {
  const result = await command.result()
  expect(result.code, result.stderr).toBe(1)
  expect(JSON.parse(result.stderr)).toMatchObject({ error: { code } })
}

async function verifyOperatorRestart(
  installation: Installation,
  page: Page,
  context: BrowserContext,
  storage: 'sqlite' | 'postgresql' = 'sqlite',
) {
  const code = await issueSetup(installation)
  if (storage === 'postgresql') {
    await expect(stat(join(installation.dataDir, 'patchbay.sqlite'))).rejects.toMatchObject({
      code: 'ENOENT',
    })
  }
  const github = await githubFixture(installation.url)
  try {
    await github.intercept(context)
    const args = serveArguments(installation)
    const server = installation.launch(args, false, undefined, github.environment)
    await server.ready()

    await page.goto(`${installation.url}/setup`)
    await page.getByLabel('Setup code', { exact: true }).fill('wrong-code')
    await page.getByRole('button', { name: 'Continue with GitHub' }).click()
    await expect(page.getByRole('alert')).toContainText('invalid or expired')
    await page.getByLabel('Setup code', { exact: true }).fill(code)
    await page.getByRole('button', { name: 'Continue with GitHub' }).click()
    await expect(page.getByRole('heading', { name: 'Confirm Installation Operator' })).toBeVisible()
    await expect(page.getByText(operator.email, { exact: true })).toBeVisible()
    expect((await installation.status()).setup).toBe('required')
    await page.getByRole('button', { name: 'Confirm Installation Operator' }).click()
    await visitPersonalWorkspace(page)
    await expect(page).toHaveURL(/\/workspaces\/[0-9a-f-]{36}$/)
    const workspace = page.url()
    await visitPersonalWorkspace(page)
    await expect(page.getByText('Installation Operator', { exact: true })).toBeVisible()
    expect((await installation.status()).setup).toBe('complete')
    expect(server.output().stdout + server.output().stderr).not.toContain(code)

    await server.stop()
    const restarted = installation.launch(args, false, undefined, github.environment)
    await restarted.ready()
    await page.reload()
    await expect(page).toHaveURL(workspace)
    await visitPersonalWorkspace(page)
    await signOutAccount(page)
    await expect(page).toHaveURL(`${installation.url}/login`)
    await page.goto(installation.url)
    await expect(page).toHaveURL(`${installation.url}/login`)
    await expect(page.getByRole('heading', { name: 'Sign in to Patchbay' })).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'Recover Installation Operator access' }),
    ).toHaveCount(storage === 'sqlite' ? 1 : 0)
    await page.getByRole('button', { name: 'Sign in with GitHub' }).click()
    await visitPersonalWorkspace(page)
    await expect(page).toHaveURL(workspace)
    await visitPersonalWorkspace(page)
    await expect(page.getByText('Installation Operator', { exact: true })).toBeVisible()
  } finally {
    await github.close()
  }
}

test('the app owner can manage signup links and see when one is used on SQLite', async ({
  installation,
  page,
}) => {
  await installation.advanceClock(0)
  await issueSetup(installation)
  const github = await githubFixture(installation.url)
  try {
    await github.intercept(page.context())
    const server = installation.launch(serveArguments(installation), false, undefined, {
      ...github.environment,
      ALLOW_SIGNUP: 'false',
      PATCHBAY_APP_OWNER_GITHUB_ID: String(operator.id),
    })
    await server.ready()
    async function inviteFriend() {
      github.select({ ...operator, login: 'renamed-owner' })
      await githubSignIn(page, installation.url)
      await expect(page).toHaveURL(`${installation.url}/connections`)
      await page.goto(`${installation.url}/profile`)
      await page.getByRole('button', { name: 'Create account invitation' }).click()
      await page.getByLabel('Recipient’s primary GitHub email').fill(friend.email)
      await page.getByRole('dialog').getByRole('button', { name: 'Create invitation' }).click()
      const url = await readInvitationLink(page)
      await signOutAccount(page)
      await expect(page).toHaveURL(`${installation.url}/login`)
      return url
    }
    const expired = await inviteFriend()
    await installation.advanceClock(7 * 24 * 60 * 60 * 1000 + 1)
    github.select(friend)
    await githubSignIn(page, installation.url)
    await expect(page.getByRole('alert')).toContainText('Public signup is closed')
    await page.goto(expired)
    await expect(page.getByRole('heading', { name: 'Invitation unavailable' })).toBeVisible()
    const active = await inviteFriend()
    expect(active).not.toBe(expired)
    github.select({ ...friend, login: 'renamed-owner' })
    await page.goto(active)
    await expect(page.getByRole('heading', { name: 'Join Patchbay' })).toBeVisible()
    await page.getByRole('button', { name: 'Continue with GitHub' }).click()
    await expect(page).toHaveURL(`${installation.url}/connections`)
    await page.goto(`${installation.url}/profile`)
    await expect(page.getByRole('button', { name: 'Create account invitation' })).toHaveCount(0)
    const forbidden = await page.request.post(
      `${installation.url}/api/identity/account-invitations`,
      {
        headers: browserHeaders(installation.url),
        data: { email: 'other@example.test' },
      },
    )
    expect(forbidden.status()).toBe(403)
    await visitPersonalWorkspace(page)
    await expect(page.getByText(friend.email, { exact: true })).toBeVisible()
    await expect(page.getByText('Installation Operator', { exact: true })).toHaveCount(0)
    await signOutAccount(page)
    await expect(page).toHaveURL(`${installation.url}/login`)
    github.select(operator)
    await githubSignIn(page, installation.url)
    await expect(page).toHaveURL(`${installation.url}/connections`)
    await page.goto(`${installation.url}/profile`)
    const table = page.getByRole('table', { name: 'Account invitations' })
    const used = table
      .getByRole('row')
      .filter({ hasText: 'Used' })
      .filter({ hasText: friend.email })
    await expect(used.getByRole('cell').nth(-2).locator('time')).toHaveAttribute('datetime', /^20/)
    await used.getByRole('button', { name: 'Delete' }).click()
    await page.getByRole('button', { name: 'Confirm deletion' }).click()
    await expect(used).toHaveCount(0)
    await page.getByRole('button', { name: 'Create account invitation' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Create invitation' }).click()
    const revoked = await readInvitationLink(page)
    const ready = table.getByRole('row').filter({ hasText: 'Ready to share' })
    await ready.getByRole('button', { name: 'Revoke' }).click()
    await page.getByRole('button', { name: 'Confirm revocation' }).click()
    await expect(table.getByText('Revoked', { exact: true })).toBeVisible()
    await page.goto(revoked)
    await expect(page.getByRole('heading', { name: 'Invitation unavailable' })).toBeVisible()
  } finally {
    await github.close()
  }
})

test('public signup is private by default and grants each new GitHub User only a Personal Workspace', async ({
  installation,
  page,
  context,
}) => {
  const code = await issueSetup(installation)
  const github = await githubFixture(installation.url)
  try {
    await github.intercept(context)
    const args = serveArguments(installation)
    const server = installation.launch(args, false, undefined, {
      ...github.environment,
      PATCHBAY_APP_OWNER_GITHUB_ID: String(friend.id),
    })
    await server.ready()

    await reachConfirmation(page, installation.url, code)
    await page.getByRole('button', { name: 'Confirm Installation Operator' }).click()
    await visitPersonalWorkspace(page)
    await expect(page).toHaveURL(/\/workspaces\/[0-9a-f-]{36}$/)
    const operatorWorkspace = page.url()
    await signOutAccount(page)
    await expect(page).toHaveURL(`${installation.url}/login`)

    github.select(friend)
    await githubSignIn(page, installation.url)
    await expect(page.getByRole('alert')).toContainText('Public signup is closed')
    await page.goto(operatorWorkspace)
    await expect(page).toHaveURL(`${installation.url}/login`)

    await server.stop()
    const settings = ['operator', 'signup', '--data-dir', installation.dataDir, '--public-signup']
    const enabled = await installation.launch([...settings, 'on', '--json']).result()
    expect(enabled.code, enabled.stderr).toBe(0)
    expect(JSON.parse(enabled.stdout)).toEqual({ publicSignup: true })

    const publicServer = installation.launch(args, false, undefined, github.environment)
    await publicServer.ready()
    github.select({ ...friend, verified: false })
    await page.goto(installation.url)
    await expect(page.getByRole('heading', { name: 'Welcome to Patchbay' })).toBeVisible()
    await page.getByRole('button', { name: 'Continue with GitHub' }).click()
    await expect(page.getByRole('alert')).toContainText('GitHub sign-in could not be completed')

    github.select({ ...friend, email: operator.email.toUpperCase() })
    await githubSignIn(page, installation.url)
    await expect(page.getByRole('alert')).toContainText('GitHub sign-in could not be completed')
    await page.goto(operatorWorkspace)
    await expect(page).toHaveURL(`${installation.url}/login`)

    github.select(friend)
    await githubSignIn(page, installation.url)
    await visitPersonalWorkspace(page)
    await expect(page).toHaveURL(/\/workspaces\/[0-9a-f-]{36}$/)
    const friendWorkspace = page.url()
    expect(friendWorkspace).not.toBe(operatorWorkspace)
    await expect(page.getByText(friend.email, { exact: true })).toBeVisible()
    await expect(page.getByText('Installation Operator', { exact: true })).toHaveCount(0)
    expect((await page.request.get(operatorWorkspace)).status()).toBe(404)
    expect((await page.request.get(`${installation.url}/api/management/v1/owner`)).status()).toBe(
      404,
    )
    await signOutAccount(page)
    await expect(page).toHaveURL(`${installation.url}/login`)

    await publicServer.stop()
    const disabled = await installation.launch([...settings, 'off', '--json']).result()
    expect(disabled.code, disabled.stderr).toBe(0)
    expect(JSON.parse(disabled.stdout)).toEqual({ publicSignup: false })
    const privateServer = installation.launch(args, false, undefined, github.environment)
    await privateServer.ready()
    github.select({
      ...friend,
      login: 'renamed-friend',
      email: 'renamed@example.test',
      verified: false,
    })
    await githubSignIn(page, installation.url)
    await visitPersonalWorkspace(page)
    await expect(page).toHaveURL(friendWorkspace)
    await visitPersonalWorkspace(page)
  } finally {
    await github.close()
  }
})

test('confirmation binds the account shown when the operator decides to claim', async ({
  installation,
  page,
  context,
}) => {
  const code = await issueSetup(installation)
  const github = await githubFixture(installation.url)
  try {
    await github.intercept(context)
    const server = installation.launch(
      serveArguments(installation),
      false,
      undefined,
      github.environment,
    )
    await server.ready()
    await reachConfirmation(page, installation.url, code)
    await expect(page.getByText(operator.email, { exact: true })).toBeVisible()

    const second = await context.newPage()
    github.select(friend)
    await reachConfirmation(second, installation.url, code)
    await expect(second.getByText(friend.email, { exact: true })).toBeVisible()

    await page.getByRole('button', { name: 'Confirm Installation Operator' }).click()
    await expect(page.getByRole('alert')).toContainText('GitHub account has changed')
    expect((await installation.status()).setup).toBe('required')
    await second.getByRole('button', { name: 'Confirm Installation Operator' }).click()
    await visitPersonalWorkspace(second)
    await expect(second).toHaveURL(/\/workspaces\/[0-9a-f-]{36}$/)
    await expect(second.getByText(friend.email, { exact: true })).toBeVisible()
    await expect(second.getByText('Installation Operator', { exact: true })).toBeVisible()
  } finally {
    await github.close()
  }
})

test('the stopped CLI replaces proof and expired continuations cannot complete setup', async ({
  installation,
  page,
  context,
}) => {
  await installation.advanceClock(0)
  const oldCode = await issueSetup(installation, 'old-proof')
  const github = await githubFixture(installation.url)
  try {
    await github.intercept(context)
    const args = serveArguments(installation)
    const server = installation.launch(args, false, undefined, github.environment)
    await server.ready()
    const onlineIssue = await installation
      .launch([
        'operator',
        'setup',
        '--data-dir',
        installation.dataDir,
        '--output',
        join(installation.directory, 'online-proof'),
        '--json',
      ])
      .result()
    expect(onlineIssue.code).toBe(1)
    expect(JSON.parse(onlineIssue.stderr).error.code).toBe('INSTALLATION_BUSY')
    await reachConfirmation(page, installation.url, oldCode)
    await server.stop()

    const replacement = await issueSetup(installation, 'replacement-proof')
    const restarted = installation.launch(args, false, undefined, github.environment)
    await restarted.ready()
    const replaced = await submitConfirmation(page.request, installation.url, operator.id)
    expect(replaced.status()).toBe(400)
    const setupUrl = `${installation.url}/api/identity/setup`
    const previousCode = await page.request.post(setupUrl, {
      headers: browserHeaders(installation.url),
      data: { code: oldCode },
    })
    expect(previousCode.status()).toBe(400)

    await reachConfirmation(page, installation.url, replacement)
    await installation.advanceClock(15 * 60 * 1000 + 1)
    const expired = await submitConfirmation(page.request, installation.url, operator.id)
    expect(expired.status()).toBe(400)
    const expiredCode = await page.request.post(setupUrl, {
      headers: browserHeaders(installation.url),
      data: { code: replacement },
    })
    expect(expiredCode.status()).toBe(400)
    expect((await installation.status()).setup).toBe('required')
  } finally {
    await github.close()
  }
})

test('setup rejects a different browser and only one racing confirmation can claim', async ({
  installation,
  browser,
  page,
  context,
}) => {
  await verifyOperatorConfirmationRace(installation, browser, page, context)
})

async function verifyOperatorConfirmationRace(
  installation: Installation,
  browser: Browser,
  page: Page,
  context: BrowserContext,
) {
  const code = await issueSetup(installation)
  const github = await githubFixture(installation.url)
  const second = await browser.newContext()
  try {
    await github.intercept(context)
    await github.intercept(second)
    const server = installation.launch(
      serveArguments(installation),
      false,
      undefined,
      github.environment,
    )
    await server.ready()
    const { url } = installation
    const headers = browserHeaders(url)
    const setupUrl = `${url}/api/identity/setup`
    for (const path of [
      '/api/auth/sign-in/social',
      '/api/auth/sign-up/email',
      '/api/owner/setup',
    ]) {
      const raw = await page.request.post(url + path, { headers, data: {} })
      expect(raw.status()).toBe(404)
    }
    const unsigned = await submitConfirmation(page.request, url, operator.id)
    expect(unsigned.status()).toBe(401)
    const crossOrigin = await page.request.post(setupUrl, {
      headers: { ...headers, Origin: 'https://elsewhere.example' },
      data: { code },
    })
    expect(crossOrigin.status()).toBe(403)

    const started = await page.request.post(setupUrl, {
      headers,
      data: { code },
    })
    expect(started.status()).toBe(200)
    const body = await started.text()
    expect(body).not.toContain(code)
    const authorization = githubAuthorizationSchema.parse(JSON.parse(body))
    const upstream = await github.authorize(new URL(authorization.url))
    const callback = upstream.headers.get('location')

    if (!callback) {
      throw new Error('Expected a GitHub authorization redirect.')
    }
    // Transfer only the library's state cookie to isolate Patchbay's browser proof.
    const currentCookies = await context.cookies(url)
    const otherCookies = currentCookies.filter((cookie) => {
      return !cookie.name.includes('operator-setup')
    })
    await second.addCookies(otherCookies)
    const transferred = await second.request.get(callback, { maxRedirects: 0 })
    expect(transferred.status()).toBe(303)
    expect(transferred.headers().location).toBe('/setup?github=failed')
    expect(github.tokenExchanges).toBe(1)
    expect((await installation.status()).setup).toBe('required')
    await second.clearCookies()

    await reachConfirmation(page, url, code)
    const secondPage = await second.newPage()
    github.select(friend)
    await reachConfirmation(secondPage, url, code)

    const results = await Promise.all([
      submitConfirmation(page.request, url, operator.id),
      submitConfirmation(secondPage.request, url, friend.id),
    ])
    expect(results.map((result) => result.status()).sort()).toEqual([200, 409])
    expect((await installation.status()).setup).toBe('complete')
    for (const [index, candidate] of [page, secondPage].entries()) {
      await candidate.goto(`${url}/workspaces`)
      await visitPersonalWorkspace(candidate)
      const assigned = results[index]?.status() === 200 ? 1 : 0
      await expect(candidate.getByText('Installation Operator', { exact: true })).toHaveCount(
        assigned,
      )
    }
    const [winner, other] = results[0].status() === 200 ? [page, secondPage] : [secondPage, page]
    const winnerWorkspace = new URL(winner.url()).pathname.replace(
      '/workspaces/',
      '/api/workspaces/',
    )
    const crossWorkspace = await other.request.get(`${url}${winnerWorkspace}`)
    expect(crossWorkspace.status()).toBe(404)
    const signup = await other.request.patch(`${url}/api/installation/public-signup`, {
      headers,
      data: { publicSignup: true },
    })
    expect(signup.status()).toBe(403)

    const replay = await page.request.post(setupUrl, {
      headers,
      data: { code },
    })
    expect(replay.status()).toBe(409)
  } finally {
    await second.close()
    await github.close()
  }
}

test('collaborative mode is explicit and its startup validates credentials and dashboard origin', async ({
  installation,
}) => {
  test.setTimeout(60_000)
  const owner = await createInstallation()
  try {
    const setup = await owner.setupOwner('owner@example.test', 'An established Owner password.')
    expect(setup.code).toBe(0)
    const refused = await owner
      .launch([
        'operator',
        'setup',
        '--data-dir',
        owner.dataDir,
        '--output',
        join(owner.directory, 'cannot-convert'),
        '--json',
      ])
      .result()
    expect(refused.code).toBe(1)
    expect(JSON.parse(refused.stderr).error.code).toBe('INSTALLATION_MODE')
    const unchanged = owner.serve()
    await unchanged.ready()
    expect(await owner.status()).toMatchObject({ setup: 'complete' })
    expect((await owner.status()).mode).toBeUndefined()
  } finally {
    await owner.dispose()
  }

  const code = await issueSetup(installation)
  const ownerSetup = await installation.setupOwner(
    'owner@example.test',
    'A different long Owner password.',
  )
  expect(ownerSetup.code).toBe(1)
  expect(JSON.parse(ownerSetup.stderr).error.code).toBe('INSTALLATION_MODE')
  const args = serveArguments(installation)
  const credentials = {
    GITHUB_CLIENT_ID: 'test-client',
    GITHUB_CLIENT_SECRET: 'never-print-this-test-secret',
  }
  for (const [arguments_, environment] of [
    [args, {}],
    [args, { GITHUB_CLIENT_ID: credentials.GITHUB_CLIENT_ID }],
    [
      args,
      {
        GITHUB_CLIENT_SECRET: credentials.GITHUB_CLIENT_SECRET,
      },
    ],
    [args.slice(0, -2), credentials],
    [[...args.slice(0, -1), 'http://dashboard.example'], credentials],
  ] as const) {
    const result = await installation
      .launch([...arguments_], false, undefined, environment)
      .result()
    expect(result.code).toBe(1)
    expect(JSON.parse(result.stderr).error.code).toBe('CONFIG_INVALID')
    expect(result.stdout + result.stderr).not.toContain(credentials.GITHUB_CLIENT_SECRET)
  }

  const https = 'https://dashboard.example'
  const server = installation.launch([...args.slice(0, -1), https], false, undefined, credentials)
  const start = () => {
    return httpRequest(`${installation.url}/api/identity/setup`, {
      method: 'POST',
      headers: { ...browserHeaders(https), Host: 'dashboard.example' },
      body: JSON.stringify({ code }),
    })
  }
  await expect
    .poll(async () => {
      const response = await httpRequest(`${installation.url}/health/ready`, {
        headers: { Host: 'dashboard.example' },
      }).catch(() => null)

      return response?.status
    })
    .toBe(200)
  const aliased = await fetch(`${installation.url}/api/installation/status`)
  expect(aliased.status).toBe(403)
  const authorized = await start()
  expect(authorized.status).toBe(200)
  const cookies = authorized.headers.getSetCookie()
  expect(cookies).toEqual(
    expect.arrayContaining([
      expect.stringMatching(/^__Host-patchbay-operator-setup=.*HttpOnly.*Secure.*SameSite=Lax/i),
    ]),
  )
  expect(cookies.join(';')).not.toContain('Domain=')
  const body: unknown = await authorized.json()
  const authorization = githubAuthorizationSchema.parse(body)
  expect(new URL(authorization.url).searchParams.get('redirect_uri')).toBe(
    `${https}/api/auth/callback/github`,
  )
  expect(server.output().stderr).not.toContain(credentials.GITHUB_CLIENT_SECRET)
  await server.stop()
  const collaborativeBackup = await installation
    .launch(
      [
        'backup',
        'export',
        '--data-dir',
        installation.dataDir,
        '--output',
        join(installation.directory, 'collaborative-backup.pby'),
        '--backup-secret-stdin',
        '--json',
      ],
      false,
      'A fixture-only backup passphrase.',
    )
    .result()
  expect(collaborativeBackup.code, collaborativeBackup.stderr).toBe(0)
  expect(JSON.parse(collaborativeBackup.stdout)).toMatchObject({ formatVersion: 1 })
})
