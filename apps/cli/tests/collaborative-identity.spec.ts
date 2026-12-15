import { existsSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { githubAuthorizationSchema } from '@patchbay/contracts'
import type { APIRequestContext, Browser, BrowserContext, Page } from '@playwright/test'
import { friend, githubFixture, operator } from './github-fixture.js'
import {
  availableLoopbackPort,
  createInstallation,
  expect,
  postgresTestStorage,
  test,
  testCommandTimeoutMs,
} from './installation.js'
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
    const installation = await createInstallation(postgresTestStorage(database.url))
    try {
      await use(installation)
    } finally {
      await installation.dispose()
    }
  },
})

function serveArguments(installation: Installation) {
  return ['serve', '--port', String(installation.port), '--origin', installation.url]
}

async function issueSetup(installation: Installation, name = 'setup-code') {
  const output = join(installation.directory, name)
  const result = await installation
    .launch(['operator', 'setup', '--output', output, '--json'])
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
    const breadcrumb = page.getByRole('navigation', { name: 'breadcrumb', exact: true })
    const currentPage = breadcrumb.locator('[aria-current="page"]')
    const navigation = page.getByRole('navigation', { name: 'Main navigation' })
    await expect(navigation.getByRole('link')).toHaveText([
      'Workspaces',
      'Connections',
      ...(postgres ? ['Skills'] : []),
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
    await visitPersonalWorkspace(page)
    await expect(currentPage).toHaveText('Personal')
    await breadcrumb.getByRole('link', { name: 'Workspaces', exact: true }).click()
    await expect(currentPage).toHaveText('Workspaces')
    await page.getByRole('link', { name: 'Create Shared Workspace' }).click()
    await expect(currentPage).toHaveText('Create Shared Workspace')
    await breadcrumb.getByRole('link', { name: 'Workspaces', exact: true }).click()
    await createSharedWorkspace(page, 'Archive')
    const studio = await createSharedWorkspace(page, 'Studio')
    await expect(currentPage).toHaveText('Studio')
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
    const appSearch = page.getByRole('searchbox', { name: 'Search apps' })
    await appSearch.fill('Integration review pending')
    await expect(page.getByText('No apps match your search.')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Add MCP server' })).toBeVisible()
    await page.getByRole('button', { name: 'Clear filters' }).click()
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
    await expect(currentPage).toHaveText('Choose a workspace')
    await expect(breadcrumb.getByRole('link')).toHaveText(['Connections', 'Add Connection'])
    await breadcrumb.getByRole('link', { name: 'Add Connection', exact: true }).click()
    await page.getByRole('link', { name: 'GitHub', exact: true }).click()
    await page.getByRole('link', { name: 'Studio', exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`${new URL(studio).pathname}/connections/new/app`))
    await page.reload()
    await expect(page.getByText('Destination: Studio (Shared Workspace)')).toBeVisible()
    await expect(currentPage).toHaveText('GitHub')
    await expect(page.getByRole('link', { name: /Choose an app/ })).toHaveCount(0)
    if (postgres) {
      await expect(page.getByRole('heading', { name: 'Connect GitHub' })).toBeVisible()
      await expect(page.getByLabel('Server URL')).toHaveValue('https://api.githubcopilot.com/mcp/')
    }
    const workspaceFilter = page.getByRole('combobox', { name: 'Filter by workspace' })
    await breadcrumb.getByRole('link', { name: 'Connections', exact: true }).click()
    await expect(workspaceFilter).toContainText('Studio')
    await page.getByRole('link', { name: 'Add Connection' }).click()
    await page.getByRole('link', { name: /Add MCP server/ }).click()
    await expect(page).toHaveURL(`${studio}/connections/new/mcp`)
    await expect(currentPage).toHaveText('Add MCP server')
    await expect(page.getByRole('link', { name: /Choose an app/ })).toHaveCount(0)
    if (postgres) {
      const authentication = page.getByRole('radiogroup', { name: 'Authentication' })
      const options = authentication.getByRole('radio')
      await expect(options).toHaveCount(4)
      const rows = await options.evaluateAll((radios) =>
        radios.map((radio) => radio.getBoundingClientRect().top),
      )
      expect(new Set(rows).size).toBe(1)
    }
    await page.getByLabel('Connection name').fill('Studio tools')
    await page.getByLabel('Server URL').fill('https://example.com/mcp')
    await page.getByRole('button', { name: 'Save Connection' }).click()
    await expect(page.getByRole('heading', { name: 'Studio tools', exact: true })).toBeVisible()
    await expect(currentPage).toHaveText('Studio tools')
    await breadcrumb.getByRole('link', { name: 'Connections', exact: true }).click()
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
      await expect(currentPage).toHaveText('Connections')
    } finally {
      releaseRead()
      await request.response()
    }
    await expect(currentPage).toHaveText('Studio tools')
    await breadcrumb.getByRole('link', { name: 'Connections', exact: true }).click()
    await workspaceFilter.click()
    await page.getByRole('option', { name: 'Personal Workspace' }).click()
    await expect(workspaceFilter).toHaveAttribute('aria-expanded', 'false')
    await expect(page.getByRole('link', { name: /Studio tools/ })).toHaveCount(0)
    await page.getByRole('link', { name: 'Add Connection' }).click()
    await page.getByRole('link', { name: 'Gmail', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Connect Gmail', exact: true })).toBeVisible()
    await expect(currentPage).toHaveText('Gmail')
    await breadcrumb.getByRole('link', { name: 'Connections', exact: true }).click()
    await expect(workspaceFilter).toContainText('Personal Workspace')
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
      postgres
        ? [
            'connections.list',
            'skills.list',
            'skills.get',
            'skills.sync',
            'skills.create',
            'skills.update',
            'skills.set_status',
          ]
        : ['connections.list', 'skills.list', 'skills.get'],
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
      await expect(currentPage).toHaveText('Clients')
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

postgresTest(
  'browse the app library and create a PostgreSQL Connection across workspaces',
  async ({ installation, page }) => {
    postgresTest.skip(!postgresBin, 'PostgreSQL binaries are required.')
    await browseWorkspaceLibrary(installation, page, true)
  },
)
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
    'interruption before PostgreSQL initialization commits rolls back the schema',
    async ({ database, installation }) => {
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
        await database.execute(`
          DO $$ BEGIN
            IF to_regclass('public.installation') IS NOT NULL
              OR to_regclass('drizzle.__drizzle_migrations') IS NOT NULL THEN
              RAISE EXCEPTION 'Interrupted initialization left a partial schema';
            END IF;
          END $$;
        `)

        const recovered = installation.launch(args, false, undefined, github.environment)
        await recovered.ready()
        const status = await installation.status()
        expect(status).toMatchObject({ setup: 'required' })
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
      await verifyOperatorRestart(installation, page, context)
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
})

async function verifyOperatorRestart(
  installation: Installation,
  page: Page,
  context: BrowserContext,
) {
  const code = await issueSetup(installation)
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
    ).toHaveCount(0)
    await page.getByRole('button', { name: 'Sign in with GitHub' }).click()
    await visitPersonalWorkspace(page)
    await expect(page).toHaveURL(workspace)
    await visitPersonalWorkspace(page)
    await expect(page.getByText('Installation Operator', { exact: true })).toBeVisible()
  } finally {
    await github.close()
  }
}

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
