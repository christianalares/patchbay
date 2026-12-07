import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { builtInPatchbayConnection, shortcutBootstrapQuery } from '@patchbay/contracts'
import Database from 'better-sqlite3'
import {
  authorizeNotionConnection,
  botInstallation,
  botTokenRow,
  connectBot,
  connectHumanClient,
  createBot,
  createSharedWorkspace,
  issueBotToken,
  openBotTokenAction,
  openBotTokenCreation,
  revealBotToken,
  setBotGrant,
} from './bot-installation.js'
import { friend } from './github-fixture.js'
import { availableLoopbackPort, createInstallation, expect, test } from './installation.js'
import { createPostgresDatabase, postgresBin } from './postgres-installation.js'
import { upstreamOAuthFixture } from './upstream-oauth.js'
import { visitPersonalWorkspace, visitWorkspaceDirectory } from './workspace-navigation.js'

test('a Personal owner creates a Bot that starts without tool grants', async ({
  page,
  installation,
}) => {
  const app = await botInstallation(installation)
  try {
    const personal = await app.claim(page)
    await app.connect(page, personal, 'Personal MCP')
    await createBot(page, 'Research Bot')
    const botUrl = page.url()
    await expect(page.getByRole('table', { name: 'Bot details' })).toContainText(
      'Personal Workspace',
    )
    const botList = `/clients?tab=bots&workspace=${personal.split('/').at(-1)}`
    const backToBots = page.getByRole('link', { name: 'Bots', exact: true })
    await expect(backToBots).toHaveAttribute('href', botList)
    await backToBots.click()
    await expect(page).toHaveURL(installation.url + botList)
    await page.reload()
    await expect(page.getByRole('tab', { name: 'Bots', selected: true })).toBeVisible()
    const bots = page.getByRole('table', { name: 'Bots', exact: true })
    await bots.getByRole('button', { name: 'Actions for Research Bot', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Edit', exact: true }).click()
    const edit = page.getByRole('dialog', { name: 'Edit Bot', exact: true })
    await expect(edit.getByLabel('Bot name')).toHaveValue('Research Bot')
    await edit.getByLabel('Bot name').fill('  Renamed Research Bot  ')
    await edit.getByRole('button', { name: 'Save changes', exact: true }).click()
    await expect(edit).toHaveCount(0)
    await expect(bots.getByRole('link', { name: 'Research Bot', exact: true })).toHaveCount(0)
    await bots.getByRole('link', { name: 'Renamed Research Bot', exact: true }).click()
    await expect(page).toHaveURL(botUrl)
    await expect(page.getByRole('heading', { name: 'Renamed Research Bot' })).toBeVisible()
    const secret = await issueBotToken(page, 'Desktop')
    app.upstream.calls.length = 0
    const mcp = await connectBot(app.resource, secret)
    try {
      const search = await mcp.callTool({
        name: 'patchbay.search',
        arguments: {},
      })
      expect(search.structuredContent).toMatchObject({ items: [] })
      const builtIn = await mcp.callTool({
        name: 'patchbay.search',
        arguments: { kind: 'built-in-tools' },
      })
      expect(builtIn.structuredContent).toMatchObject({
        items: [{ toolName: 'connections.list' }],
      })
      const shortcuts = await mcp.callTool({
        name: 'patchbay.search',
        arguments: { query: shortcutBootstrapQuery },
      })
      expect(shortcuts.structuredContent).toEqual({ items: [] })
      const target = {
        connectionId: builtInPatchbayConnection.id,
        toolId: builtInPatchbayConnection.shortcutList.id,
      }
      await expect(
        mcp.callTool({
          name: 'patchbay.describe',
          arguments: target,
        }),
      ).rejects.toMatchObject({ data: { code: 'TOOL_UNAVAILABLE' } })
      await expect(
        mcp.callTool({
          name: 'patchbay.call',
          arguments: {
            ...target,
            definitionFingerprint: `sha256:${'a'.repeat(64)}`,
            arguments: {},
          },
        }),
      ).rejects.toMatchObject({ data: { code: 'TOOL_UNAVAILABLE' } })
      expect(app.upstream.calls).toEqual([])
    } finally {
      await mcp.close()
    }

    await app.stop()
    // Reconstruct the stopped schema just before token suffixes were introduced.
    const database = new Database(join(installation.dataDir, 'patchbay.sqlite'))
    try {
      database.exec(`
        ALTER TABLE user_client_authorization DROP COLUMN connection_grants;
        ALTER TABLE bot_token DROP COLUMN suffix;
        DELETE FROM __drizzle_migrations
          WHERE created_at IN (SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 3);
      `)
    } finally {
      database.close()
    }
    await app.restart()
    await expectBearerStatus(app.resource, secret, 401)
    await page.goto(botUrl)
    await expect(page.getByRole('heading', { name: 'Renamed Research Bot' })).toBeVisible()
    await expect(page.getByText('No tokens yet.', { exact: true })).toBeVisible()
  } finally {
    await app.close()
  }
})

for (const backend of ['SQLite', 'PostgreSQL'] as const) {
  test(`${backend} moves and deletes a Bot without carrying its access to another Workspace`, async ({
    page,
    installation: local,
  }) => {
    test.skip(backend === 'PostgreSQL' && !postgresBin, 'Set PATCHBAY_TEST_POSTGRES_BIN.')
    test.setTimeout(75_000)
    const database = backend === 'PostgreSQL' ? await createPostgresDatabase() : undefined
    const installation = database
      ? await createInstallation({
          DATABASE_URL: database.url,
          AUTH_SECRET: 'postgres-bot-move-fixture-authentication-secret',
        })
      : local
    try {
      const app = await botInstallation(installation)
      try {
        const personal = await app.claim(page)
        const connection = await app.connect(page, personal, 'Original workspace MCP')
        await app.probe(page, personal, connection)
        await createBot(page, 'Movable Bot')
        const sourceUrl = page.url()
        const oldToken = await issueBotToken(page, 'Original token')
        const sourceAccess = `${installation.url}${personal}/connections/${connection}/access`
        await page.goto(sourceAccess)
        await setBotGrant(page, 'Movable Bot', 'All tools')
        await expectBearerStatus(app.resource, oldToken, 200)
        const shared = await createSharedWorkspace(page, 'Destination Workspace')
        const destinationUrl = sourceUrl.replace(personal, shared)
        await page.goto(`${installation.url}/clients?tab=bots`)
        await page.getByRole('button', { name: 'Actions for Movable Bot', exact: true }).click()
        await page.getByRole('menuitem', { name: 'Edit', exact: true }).click()

        const edit = page.getByRole('dialog', { name: 'Edit Bot', exact: true })
        const workspace = edit.getByRole('combobox', { name: 'Workspace', exact: true })
        await expect(workspace).toContainText('Personal Workspace')
        await workspace.click()
        await page.getByRole('option', { name: 'Destination Workspace', exact: true }).click()
        await expect(edit.getByText('Moving revokes', { exact: false })).toBeVisible()
        await edit.getByRole('button', { name: 'Save changes', exact: true }).click()
        await expect(page).toHaveURL(destinationUrl)
        await expect(page.getByRole('table', { name: 'Bot details' })).toContainText(
          'Destination Workspace',
        )
        await expect(botTokenRow(page, 'Original token')).toContainText('Revoked')
        await expectBearerStatus(app.resource, oldToken, 401)
        const transferredToken = await issueBotToken(page, 'Destination token')
        const client = await connectBot(app.resource, transferredToken)
        try {
          const result = await client.callTool({ name: 'patchbay.search', arguments: {} })
          expect(result.structuredContent).toEqual({ items: [] })
        } finally {
          await client.close()
        }

        await page.goto(sourceUrl)
        await expect(page.getByRole('alert')).toContainText('Bot not found in this Workspace')
        await page.goto(destinationUrl)
        await page.getByRole('button', { name: 'Edit Bot', exact: true }).click()
        await workspace.click()
        await page.getByRole('option', { name: 'Personal Workspace', exact: true }).click()
        await edit.getByRole('button', { name: 'Save changes', exact: true }).click()
        await expect(page).toHaveURL(sourceUrl)
        await expectBearerStatus(app.resource, transferredToken, 401)
        await page.goto(sourceAccess)
        await expect(
          page
            .getByRole('table', { name: 'Bot Connection Grants' })
            .getByRole('row', { name: /Movable Bot/ }),
        ).toContainText('No grant')
        await page.goto(sourceUrl)
        const finalToken = await issueBotToken(page, 'Token before deletion')
        await page.getByRole('button', { name: 'Delete Bot', exact: true }).click()
        const deletion = page.getByRole('alertdialog', { name: 'Delete Bot?' })
        await deletion.getByRole('button', { name: 'Cancel' }).click()
        await expect(deletion).toHaveCount(0)
        await expectBearerStatus(app.resource, finalToken, 200)
        await page.getByRole('button', { name: 'Delete Bot', exact: true }).click()
        await deletion.getByRole('button', { name: 'Delete Bot', exact: true }).click()
        await expect(page).toHaveURL(/\/clients\?tab=bots/)
        await expect(page.getByText('No Bots yet.', { exact: true })).toBeVisible()
        await expectBearerStatus(app.resource, finalToken, 401)
      } finally {
        await app.close()
      }
    } finally {
      if (database) {
        await installation.dispose()
        await database.dispose()
      }
    }
  })
}

test('Bot tokens can be revealed again after hiding the tab and reloading the page', async ({
  page,
  installation,
}) => {
  test.setTimeout(60_000)
  const app = await botInstallation(installation)
  let markCaptured = () => {}
  const captured = new Promise<void>((resolve) => {
    markCaptured = resolve
  })
  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  try {
    await app.claim(page)
    await createBot(page, 'Background Bot')
    const existing = await issueBotToken(page, 'Existing token')
    await botTokenRow(page, 'Existing token')
      .getByRole('button', { name: 'Reveal token for Existing token' })
      .click()
    expect(await revealBotToken(page)).toBe(existing)

    await page.route('**/_serverFn/**', async (route) => {
      if (!route.request().postData()?.includes('Background token')) {
        await route.continue()

        return
      }

      const response = await route.fetch()
      expect(response.ok()).toBe(true)
      expect(response.headers()['cache-control']).toContain('no-store')
      expect(await response.text()).not.toContain('pb_bot_')
      markCaptured()
      await held
      await route.fulfill({ response })
    })
    // Chromium's fixture pages do not reliably background other tabs in headless mode.
    async function visibility(state: 'hidden' | 'visible') {
      await page.evaluate((state) => {
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          value: state,
        })
        document.dispatchEvent(new Event('visibilitychange'))
      }, state)
    }
    const createToken = await openBotTokenCreation(page)
    await createToken.getByLabel('Token name').fill('Background token')
    await createToken.getByRole('button', { name: 'Create token' }).click()
    await captured
    await visibility('hidden')
    release()
    await expect(botTokenRow(page, 'Background token')).toBeVisible()
    await expect(createToken).toHaveCount(0)
    const revealDialog = page.getByRole('dialog', { name: 'Bot token', exact: true })
    const secret = page.locator('input[aria-label="Bot token"]')
    await expect(secret).toHaveCount(0)
    await visibility('visible')
    const eye = botTokenRow(page, 'Background token').getByRole('button', {
      name: 'Reveal token for Background token',
      exact: true,
    })
    await expect(revealDialog).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'New Bot token' })).toHaveCount(0)
    await expect(secret).toHaveCount(0)
    const revealResponse = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' && response.url().includes('/_serverFn/'),
    )
    await eye.click()
    await expect(revealDialog).toBeVisible()
    await expect(secret).toHaveValue(/^pb_bot_[A-Za-z0-9_-]{43}$/)
    expect((await revealResponse).headers()['cache-control']).toContain('no-store')
    const revealed = await secret.inputValue()
    const suffix = revealed.slice(-4)

    await visibility('hidden')
    await visibility('visible')
    await expect(secret).toHaveCount(0)
    await expect(eye).toBeEnabled()
    await expect(botTokenRow(page, 'Background token')).toContainText(`••••••••${suffix}`)
    await page.reload()
    await expect(secret).toHaveCount(0)
    await eye.click()
    await expect(secret).toHaveValue(revealed)
    await revealDialog.getByRole('button', { name: 'Done' }).click()

    await openBotTokenAction(page, 'Existing token', 'Rotate token')
    const rotation = page.getByRole('dialog', { name: 'Rotate Existing token' })
    await rotation.getByRole('radio', { name: '7 days' }).check()
    await rotation.getByRole('button', { name: 'Cancel' }).click()
    await expect(rotation).toHaveCount(0)
    await openBotTokenAction(page, 'Existing token', 'Revoke token')
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click()
    await expect(secret).toHaveCount(0)
  } finally {
    release()
    await app.close()
  }
})

test('rotating or revoking one Bot token preserves other credentials and expiry stops dispatch', async ({
  page,
  installation,
}) => {
  test.setTimeout(75_000)
  const now = Date.now()
  const day = 86_400_000
  await installation.freezeClock(now)
  const app = await botInstallation(installation)
  const clients: Awaited<ReturnType<typeof connectBot>>[] = []
  try {
    const personal = await app.claim(page)
    const connection = await app.connect(page, personal, 'Token fixture MCP')
    const [observed] = await app.probe(page, personal, connection)

    if (!observed) {
      throw new Error('The fixture Connection must expose a tool.')
    }

    const { name: _name, ...target } = observed
    await createBot(page, 'Token Bot')
    const botUrl = page.url()
    const week = await issueBotToken(page, 'Week', '7 days')
    const desktop = await issueBotToken(page, 'Desktop')
    const backup = await issueBotToken(page, 'Fallback', '90 days')
    const runner = await issueBotToken(page, 'Runner', 'Never')
    const browserHasSecret = await page.evaluate((value) => {
      return JSON.stringify({
        local: { ...localStorage },
        session: { ...sessionStorage },
      }).includes(value)
    }, runner)
    expect(browserHasSecret).toBe(false)
    const entry = (name: string) => botTokenRow(page, name)
    for (const [name, days] of [
      ['Week', 7],
      ['Desktop', 30],
      ['Fallback', 90],
    ] as const) {
      const expiry = new Date(now + days * day).toISOString()
      await expect(entry(name).locator(`time[datetime="${expiry}"]`)).toBeVisible()
    }
    await expect(entry('Runner')).toContainText('Never expires')
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Token Bot' })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Bot token', exact: true })).toHaveCount(0)
    await expect(entry('Runner')).toContainText(`••••••••${runner.slice(-4)}`)
    await page.goto(`${installation.url}${personal}/connections/${connection}/access`)
    await setBotGrant(page, 'Token Bot', 'All tools')
    await page.goto(botUrl)

    async function open(token: string) {
      const mcp = await connectBot(app.resource, token)
      clients.push(mcp)

      return mcp
    }
    function invoke(mcp: Awaited<ReturnType<typeof connectBot>>) {
      return mcp.callTool({
        name: 'patchbay.call',
        arguments: { ...target, arguments: { query: 'token test' } },
      })
    }
    const primaryClient = await open(desktop)
    const weekClient = await open(week)
    const runnerClient = await open(runner)
    const fallbackClient = await open(backup)
    for (const client of clients) {
      expect((await invoke(client)).content).toHaveLength(1)
    }
    await openBotTokenAction(page, 'Desktop', 'Rotate token')
    const rotation = page.getByRole('dialog', { name: /Rotate Desktop/ })
    const defaultLifetime = rotation.getByRole('radio', { name: '30 days' })
    const replacementLifetime = rotation.getByRole('radio', { name: '90 days' })
    await expect(defaultLifetime).toBeChecked()
    await defaultLifetime.press('ArrowRight')
    await expect(replacementLifetime).toBeChecked()
    await replacementLifetime.press('ArrowLeft')
    await rotation
      .locator('label')
      .filter({ has: page.getByRole('radio', { name: '90 days' }) })
      .click({ position: { x: 4, y: 4 } })
    await expect(replacementLifetime).toBeChecked()
    app.upstream.calls.length = 0
    const rotating = await app.holdFinalDispatch()
    const pendingRotation = invoke(primaryClient).catch((error: unknown) => {
      return {
        error,
      }
    })
    try {
      await rotating.reached()
      await rotation.getByRole('button', { name: 'Rotate token' }).click()
      await expect(page.getByRole('dialog', { name: 'Bot token', exact: true })).toBeVisible()
    } finally {
      await rotating.release()
    }
    expect(await pendingRotation).toMatchObject({
      error: { data: { code: 'TOOL_UNAVAILABLE' } },
    })
    expect(app.upstream.calls.some(({ method }) => method === 'tools/call')).toBe(false)
    const replacement = await revealBotToken(page)
    await expect(entry('Desktop').filter({ hasText: 'Revoked' })).toHaveCount(1)
    expect(replacement === desktop).toBe(false)
    const replacementExpiry = new Date(now + 90 * day).toISOString()
    await expect(
      entry('Desktop')
        .filter({ hasNotText: 'Revoked' })
        .locator(`time[datetime="${replacementExpiry}"]`),
    ).toBeVisible()
    await expectBearerStatus(app.resource, desktop, 401)
    const replacementClient = await open(replacement)
    expect((await invoke(replacementClient)).content).toHaveLength(1)
    expect((await invoke(runnerClient)).content).toHaveLength(1)
    expect((await invoke(fallbackClient)).content).toHaveLength(1)

    function nextTokenRequest() {
      return page.waitForRequest((request) => {
        return (
          request.method() === 'POST' && new URL(request.url()).pathname.startsWith('/_serverFn/')
        )
      })
    }
    const fallbackReveal = nextTokenRequest()
    await entry('Fallback').getByRole('button', { name: 'Reveal token for Fallback' }).click()
    const fallbackRequest = await fallbackReveal
    expect(await revealBotToken(page)).toBe(backup)

    await openBotTokenAction(page, 'Fallback', 'Revoke token')
    await page.getByRole('button', { name: 'Confirm revocation' }).click()
    const fallbackEntry = entry('Fallback')
    await expect(fallbackEntry.getByText('Revoked', { exact: true })).toHaveClass(
      /text-destructive/,
    )
    await expect(
      fallbackEntry.getByRole('button', { name: 'Reveal token for Fallback' }),
    ).toHaveCount(0)
    const headers = {
      Origin: installation.url,
      'Content-Type': 'application/json',
      'X-Patchbay-Request': '1',
      'x-tsr-serverFn': 'true',
    }
    const rejectedReveal = await page.request.post(fallbackRequest.url(), {
      headers,
      data: fallbackRequest.postData() ?? '',
    })
    expect(rejectedReveal.status()).toBe(409)
    expect(await rejectedReveal.text()).not.toContain('pb_bot_')

    const runnerReveal = nextTokenRequest()
    await entry('Runner').getByRole('button', { name: 'Reveal token for Runner' }).click()
    const runnerRequest = await runnerReveal
    expect(await revealBotToken(page)).toBe(runner)

    await openBotTokenAction(page, 'Fallback', 'Delete token')
    const deletion = page.getByRole('alertdialog', { name: 'Delete revoked token?' })
    await deletion.getByRole('button', { name: 'Cancel' }).click()
    await expect(fallbackEntry).toBeVisible()
    await openBotTokenAction(page, 'Fallback', 'Delete token')
    const deleting = nextTokenRequest()
    await deletion.getByRole('button', { name: 'Delete token', exact: true }).click()
    const deleteRequest = await deleting
    await expect(deletion).toHaveCount(0)
    await page.reload()
    await expect(entry('Runner')).toBeVisible()
    await expect(fallbackEntry).toHaveCount(0)
    const rejectedDelete = await page.request.post(deleteRequest.url(), {
      headers,
      data: runnerRequest.postData() ?? '',
    })
    expect(rejectedDelete.status()).toBe(409)
    await expect(entry('Runner')).toBeVisible()
    app.upstream.calls.length = 0
    await expectBearerStatus(app.resource, backup, 401)
    expect(app.upstream.calls).toEqual([])
    expect((await invoke(replacementClient)).content).toHaveLength(1)

    // Advance across the exact expiry during final outbound DNS, after preparation.
    await installation.freezeClock(now + 7 * day - 1)
    await expectBearerStatus(app.resource, week, 200)
    app.upstream.calls.length = 0
    const expiring = await app.holdFinalDispatch()
    const pendingExpiry = invoke(weekClient).catch((error: unknown) => {
      return {
        error,
      }
    })
    try {
      await expiring.reached()
      await installation.advanceClock(1)
    } finally {
      await expiring.release()
    }
    expect(await pendingExpiry).toMatchObject({
      error: { data: { code: 'TOOL_UNAVAILABLE' } },
    })
    expect(app.upstream.calls.some(({ method }) => method === 'tools/call')).toBe(false)
    await expectBearerStatus(app.resource, week, 401)
    await expectBearerStatus(app.resource, runner, 200)
    const custody = [week, desktop, backup, runner, replacement]
    const output = JSON.stringify(app.output())
    expect(custody.some((secret) => output.includes(secret))).toBe(false)
    await app.restart()
    const database = await readFile(join(installation.dataDir, 'patchbay.sqlite'))
    expect(custody.some((secret) => database.includes(secret))).toBe(false)
    const restarted = await open(runner)
    expect((await invoke(restarted)).content).toHaveLength(1)
    await expectBearerStatus(app.resource, replacement, 200)
    for (const token of [desktop, backup, week]) {
      await expectBearerStatus(app.resource, token, 401)
    }
    await installation.freezeClock(now + 90 * day)
    await expectBearerStatus(app.resource, replacement, 401)
    expect((await invoke(restarted)).content).toHaveLength(1)
  } finally {
    await Promise.all(clients.map((client) => client.close()))
    await app.close()
  }
})

async function expectBearerStatus(resource: string, token: string, status: number) {
  const response = await fetch(resource, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'server/discover' }),
  })
  expect(response.status).toBe(status)
  expect((await response.text()).includes(token)).toBe(false)
}

test('PostgreSQL Bots use live Workspace grants and independent tokens across restart', async ({
  page,
}) => {
  test.skip(!postgresBin, 'Set PATCHBAY_TEST_POSTGRES_BIN to the PostgreSQL bin directory.')
  test.setTimeout(75_000)
  const database = await createPostgresDatabase()
  const installation = await createInstallation({
    DATABASE_URL: database.url,
    AUTH_SECRET: 'postgres-bot-fixture-authentication-secret',
  })

  try {
    const now = Date.now()
    await installation.freezeClock(now)
    const app = await botInstallation(installation)

    try {
      await app.claim(page)
      const workspace = await createSharedWorkspace(page, 'Automation')
      const connection = await app.connect(page, workspace, 'Fixture MCP')
      const [observed] = await app.probe(page, workspace, connection)

      if (!observed) {
        throw new Error('The fixture Connection must expose a tool.')
      }

      const { name: _name, ...target } = observed
      await expect(page.getByRole('link', { name: 'Bots', exact: true })).toBeVisible()
      await createBot(page, 'Reporting Bot')
      const botUrl = page.url()
      const primary = await issueBotToken(page, 'Primary', '7 days')
      const fallback = await issueBotToken(page, 'Fallback', '7 days')
      const client = await connectBot(app.resource, fallback)

      try {
        const search = await client.callTool({ name: 'patchbay.search', arguments: {} })
        expect(search.structuredContent).toMatchObject({ items: [] })
        const builtIn = await client.callTool({
          name: 'patchbay.search',
          arguments: { kind: 'built-in-tools' },
        })
        expect(builtIn.structuredContent).toMatchObject({
          items: [{ toolName: 'connections.list' }],
        })
        const inventory = () =>
          client.callTool({
            name: 'patchbay.search',
            arguments: { kind: 'connections' },
          })
        expect((await inventory()).structuredContent).toEqual({ connections: [] })
        const invoke = () => {
          return client.callTool({
            name: 'patchbay.call',
            arguments: { ...target, arguments: { query: 'report' } },
          })
        }
        app.upstream.calls.length = 0
        await expect(invoke()).rejects.toMatchObject({ data: { code: 'TOOL_UNAVAILABLE' } })
        expect(app.upstream.calls).toEqual([])

        await page.goto(`${installation.url}${workspace}/connections/${connection}/access`)
        await setBotGrant(page, 'Reporting Bot', 'All tools')
        expect((await inventory()).structuredContent).toMatchObject({
          connections: [
            {
              connectionId: connection,
              connectionName: 'Fixture MCP',
              workspaceName: 'Automation',
            },
          ],
        })
        expect(app.upstream.calls).toEqual([])
        expect((await invoke()).content).toHaveLength(1)

        await page.goto(botUrl)
        await page.getByRole('button', { name: 'Edit Bot', exact: true }).click()
        const edit = page.getByRole('dialog', { name: 'Edit Bot', exact: true })
        await edit.getByLabel('Bot name').fill('Renamed Reporting Bot')
        await edit.getByRole('button', { name: 'Save changes', exact: true }).click()
        await expect(page.getByRole('heading', { name: 'Renamed Reporting Bot' })).toBeVisible()
        await expect(page).toHaveURL(botUrl)
        const primaryEntry = botTokenRow(page, 'Primary')
        await openBotTokenAction(page, 'Primary', 'Revoke token')
        await page.getByRole('button', { name: 'Confirm revocation' }).click()
        await expect(primaryEntry).toContainText('Revoked')
        const mcpPort = await availableLoopbackPort()
        const humanResource = `http://127.0.0.1:${mcpPort}`
        await app.restart(['--mcp-port', String(mcpPort), '--mcp-origin', humanResource])
        await expectBearerStatus(app.resource, primary, 401)
        await page.goto(botUrl)
        await expect(
          primaryEntry.getByRole('button', { name: 'Reveal token for Primary' }),
        ).toHaveCount(0)
        await botTokenRow(page, 'Fallback')
          .getByRole('button', { name: 'Reveal token for Fallback' })
          .click()
        expect(await revealBotToken(page)).toBe(fallback)
        await openBotTokenAction(page, 'Primary', 'Delete token')
        const deletion = page.getByRole('alertdialog', { name: 'Delete revoked token?' })
        await deletion.getByRole('button', { name: 'Delete token', exact: true }).click()
        await expect(deletion).toHaveCount(0)
        await page.reload()
        await expect(botTokenRow(page, 'Fallback')).toBeVisible()
        await expect(primaryEntry).toHaveCount(0)
        await expectBearerStatus(`${humanResource}/mcp`, fallback, 401)
        expect((await invoke()).content).toHaveLength(1)

        await page.goto(`${installation.url}${workspace}/connections/${connection}/access`)
        const botGrant = page
          .getByRole('table', { name: 'Bot Connection Grants' })
          .getByRole('row', { name: /Renamed Reporting Bot/ })
        await botGrant.getByRole('button', { name: 'Edit grant' }).click()
        await page.getByRole('button', { name: 'Remove grant' }).click()
        await expect(botGrant).toContainText('No grant')
        app.upstream.calls.length = 0
        expect((await inventory()).structuredContent).toEqual({ connections: [] })
        await expect(invoke()).rejects.toMatchObject({ data: { code: 'TOOL_UNAVAILABLE' } })
        expect(app.upstream.calls).toEqual([])

        await installation.freezeClock(now + 7 * 86_400_000)
        await expectBearerStatus(app.resource, fallback, 401)
      } finally {
        await client.close()
      }

      await installation.freezeClock(now)
      await expectBearerStatus(app.resource, fallback, 200)
      await app.stop()
      await database.execute(`
        ALTER TABLE user_client_authorization DROP COLUMN connection_grants;
        DELETE FROM drizzle.__drizzle_migrations
          WHERE created_at IN (SELECT created_at FROM drizzle.__drizzle_migrations ORDER BY created_at DESC LIMIT 2);
      `)
      await app.restart()
      await expectBearerStatus(app.resource, fallback, 401)
      await page.goto(botUrl)
      await expect(page.getByRole('heading', { name: 'Renamed Reporting Bot' })).toBeVisible()
      await expect(page.getByText('No tokens yet.', { exact: true })).toBeVisible()
    } finally {
      await app.stop()
      await app.close()
    }
  } finally {
    await installation.dispose()
    await database.dispose()
  }
})

for (const phase of ['before provider handoff', 'after provider handoff'] as const) {
  test(`Bot revocation ${phase} preserves the shared OAuth credential`, async ({
    page,
    installation,
  }) => {
    test.setTimeout(60_000)
    await installation.freezeClock(Date.now())
    const upstream = await upstreamOAuthFixture(true, 'https://mcp.notion.com')
    upstream.controls.scope = 'default'
    upstream.controls.resource = `${upstream.origin}/mcp`
    upstream.controls.expiresIn = 120
    upstream.controls.uniqueTokens = true
    const app = await botInstallation(installation, upstream)
    const clients: Awaited<ReturnType<typeof connectBot>>[] = []
    try {
      const personal = await app.claim(page)
      const connectionId = await authorizeNotionConnection(page, personal, upstream)
      const [observed] = await app.probe(page, personal, connectionId)

      if (!observed) {
        throw new Error('The fixture Connection must expose a tool.')
      }

      await page.goto(installation.url + personal)
      await createBot(page, 'OAuth Bot')
      const botUrl = page.url()
      const withdrawn = await connectBot(
        app.resource,
        await issueBotToken(page, 'Revoke this token'),
      )
      clients.push(withdrawn)
      const other = await connectBot(app.resource, await issueBotToken(page, 'Keep this token'))
      clients.push(other)
      await page.goto(`${installation.url}${personal}/connections/${connectionId}/access`)
      await setBotGrant(page, 'OAuth Bot', 'All tools')
      await page.goto(botUrl)
      await expect(
        botTokenRow(page, 'Revoke this token').getByRole('button', {
          name: 'Actions for Revoke this token',
        }),
      ).toBeEnabled()

      const { name: _name, ...target } = observed
      const invoke = (client: typeof other) => {
        return client.callTool({
          name: 'patchbay.call',
          arguments: { ...target, arguments: { query: 'shared grant' } },
        })
      }
      const refreshes = () => {
        return upstream.traffic.filter(
          ({ path, body }) => path === '/token' && body.get('grant_type') === 'refresh_token',
        )
      }
      const calls = () => upstream.resource.calls.filter(({ method }) => method === 'tools/call')
      await expect(invoke(withdrawn)).resolves.toMatchObject({
        content: [{ type: 'text' }],
      })
      await expect(invoke(other)).resolves.toMatchObject({
        content: [{ type: 'text' }],
      })
      upstream.traffic.length = 0
      upstream.resource.calls.length = 0
      await installation.advanceClock(61_000)

      const beforeHandoff = phase === 'before provider handoff'
      const gate = beforeHandoff ? await app.holdFinalDispatch(1) : undefined
      upstream.controls.holdToken = !beforeHandoff
      const denied = invoke(withdrawn).catch((error: unknown) => ({ error }))
      try {
        if (gate) {
          await gate.reached()
          expect(upstream.traffic).toEqual([])
        } else {
          await expect.poll(() => upstream.held.length).toBe(1)
          expect(refreshes()).toHaveLength(1)
        }
        await openBotTokenAction(page, 'Revoke this token', 'Revoke token')
        await page.getByRole('button', { name: 'Confirm revocation' }).click()
        await expect(page.getByRole('alertdialog')).toHaveCount(0)
      } finally {
        await gate?.release()
        upstream.controls.holdToken = false
        upstream.release()
      }
      expect(await denied).toMatchObject({
        error: { data: { code: 'TOOL_UNAVAILABLE' } },
      })
      expect(refreshes()).toHaveLength(beforeHandoff ? 0 : 1)
      expect(calls()).toEqual([])
      if (beforeHandoff) {
        expect(upstream.traffic).toEqual([])
      }
      await app.restart()
      await expect(invoke(other)).resolves.toMatchObject({
        content: [{ type: 'text' }],
      })
      expect(refreshes()).toHaveLength(1)
      expect(calls()).toMatchObject([{ authorization: expect.stringContaining('rotated-') }])
    } finally {
      upstream.release()
      await Promise.all(clients.map((client) => client.close()))
      await app.close()
      await upstream.close()
    }
  })
}

test('a Personal Bot follows live tool grants and cannot reach another Workspace', async ({
  page,
  installation,
}) => {
  test.setTimeout(60_000)
  const app = await botInstallation(installation)
  try {
    const personal = await app.claim(page)
    const own = await app.connect(page, personal, 'Personal MCP')
    app.upstream.controls.tools = [
      { name: 'read', inputSchema: { type: 'object' } },
      { name: 'write', inputSchema: { type: 'object' } },
    ]
    const [read, write] = await app.probe(page, personal, own)
    expect(read?.name).toBe('read')
    expect(write?.name).toBe('write')

    if (!read || !write) {
      throw new Error('The fixture must expose both Personal tools.')
    }

    const shared = await createSharedWorkspace(page, 'Other Workspace')
    const other = await app.connect(page, shared, 'Shared MCP')
    const [foreign] = await app.probe(page, shared, other)

    if (!foreign) {
      throw new Error('The fixture must expose a Shared tool.')
    }

    await page.goto(installation.url + personal)
    await createBot(page, 'Personal Bot')
    const botUrl = page.url()
    const mcp = await connectBot(app.resource, await issueBotToken(page, 'Worker'))
    try {
      const details = `${installation.url}${personal}/connections/${own}`
      await page.goto(details)
      const access = page.getByRole('link', { name: 'Access', exact: true })
      await expect(access).toBeVisible()
      await access.click()
      const row = page
        .getByRole('table', { name: 'Bot Connection Grants' })
        .getByRole('row', { name: /Personal Bot/ })
      await expect(row.getByText('No grant', { exact: true })).toBeVisible()
      await row.getByRole('button', { name: 'Edit grant' }).click()
      await page.getByRole('radio', { name: 'Selected tools', exact: true }).check()
      await page.getByRole('checkbox', { name: 'read', exact: true }).check()
      await page.getByRole('button', { name: 'Save grant' }).click()
      await expect(row.getByText('Selected tools', { exact: true })).toBeVisible()

      const search = () => mcp.callTool({ name: 'patchbay.search', arguments: {} })
      const invoke = ({ name: _name, ...target }: typeof read) => {
        return mcp.callTool({
          name: 'patchbay.call',
          arguments: { ...target, arguments: {} },
        })
      }
      expect((await search()).structuredContent).toMatchObject({
        items: [{ connectionId: own, toolName: 'read' }],
      })
      expect((await invoke(read)).content).toEqual([
        { type: 'text', text: 'Selected account result' },
      ])
      app.upstream.calls.length = 0
      for (const denied of [write, foreign]) {
        await expect(invoke(denied)).rejects.toMatchObject({
          data: { code: 'TOOL_UNAVAILABLE' },
        })
        await expect(
          mcp.callTool({
            name: 'patchbay.describe',
            arguments: {
              connectionId: denied.connectionId,
              toolId: denied.toolId,
            },
          }),
        ).rejects.toMatchObject({ data: { code: 'TOOL_UNAVAILABLE' } })
      }
      expect(app.upstream.calls).toEqual([])

      await row.getByRole('button', { name: 'Edit grant' }).click()
      await page.getByRole('radio', { name: 'Read-only', exact: true }).check()
      await page.getByRole('button', { name: 'Save grant' }).click()
      await expect(row.getByText('Read-only', { exact: true })).toBeVisible()
      expect((await search()).structuredContent).toEqual({ items: [] })
      expect(app.upstream.calls).toEqual([])

      await page.getByRole('link', { name: 'Tools', exact: true }).click()
      await page.getByRole('link', { name: 'Review read' }).click()
      await page.getByRole('combobox', { name: 'Reviewed effect' }).click()
      await page.getByRole('option', { name: 'Read-only', exact: true }).click()
      await page.getByRole('button', { name: 'Save classification' }).click()
      await expect(
        page.locator('[data-slot=badge]').getByText('Read-only', { exact: true }),
      ).toBeVisible()
      expect((await search()).structuredContent).toMatchObject({
        items: [{ toolName: 'read' }],
      })

      await page.goto(`${details}/access`)
      await row.getByRole('button', { name: 'Edit grant' }).click()
      await page.getByRole('radio', { name: 'All tools', exact: true }).check()
      await page.getByRole('button', { name: 'Save grant' }).click()
      await expect(row.getByText('All tools', { exact: true })).toBeVisible()
      expect((await invoke(write)).content).toHaveLength(1)

      await row.getByRole('button', { name: 'Edit grant' }).click()
      await page.getByRole('button', { name: 'Remove grant' }).click()
      await expect(row.getByText('No grant', { exact: true })).toBeVisible()
      app.upstream.calls.length = 0
      expect((await search()).structuredContent).toEqual({ items: [] })
      await expect(invoke(read)).rejects.toMatchObject({
        data: { code: 'TOOL_UNAVAILABLE' },
      })
      expect(app.upstream.calls).toEqual([])

      const path = new URL(botUrl).pathname
      await page.goto(installation.url + path.replace(personal, shared))
      await expect(page.getByRole('alert')).toContainText('Bot not found in this Workspace')
    } finally {
      await mcp.close()
    }
  } finally {
    await app.close()
  }
})

test('Shared Owners and Admins manage Bots while members and human clients retain their own authority', async ({
  page,
  browser,
  installation,
}) => {
  test.setTimeout(90_000)
  const app = await botInstallation(installation)
  const adminContext = await browser.newContext()
  const memberContext = await browser.newContext()
  const clients: Awaited<ReturnType<typeof connectBot>>[] = []
  try {
    const personal = await app.claim(page)
    const personalConnection = await app.connect(page, personal, 'Owner MCP')
    await app.probe(page, personal, personalConnection)
    await createBot(page, 'Owner Personal Bot')
    const personalBotId = new URL(page.url()).pathname.split('/').filter(Boolean).at(-1) ?? ''

    const shared = await createSharedWorkspace(page, 'Shared Bot Studio')
    const sharedConnection = await app.connect(page, shared, 'Studio MCP')
    const [observed] = await app.probe(page, shared, sharedConnection)

    if (!observed) {
      throw new Error('The fixture must expose a Shared tool.')
    }

    await createBot(page, 'Owner Shared Bot')
    const ownerBotUrl = page.url()
    const admin = await adminContext.newPage()
    const member = await memberContext.newPage()
    await app.invite(page, admin, shared, friend, 'Workspace Admin')
    await app.invite(
      page,
      member,
      shared,
      {
        id: 789,
        login: 'ordinary',
        email: 'ordinary@example.test',
      },
      'Workspace Member',
    )
    await expect(member.getByRole('link', { name: 'Bots', exact: true })).toHaveCount(0)
    await member.getByRole('link', { name: 'Clients', exact: true }).click()
    await member.getByRole('tab', { name: 'Bots', exact: true }).click()
    await member.getByRole('button', { name: 'Create Bot', exact: true }).click()
    const createDialog = member.getByRole('dialog', { name: 'Create Bot' })
    const destination = createDialog.getByRole('combobox', { name: 'Workspace', exact: true })
    await expect(destination).toContainText('Personal Workspace')
    await destination.click()
    await expect(member.getByRole('option')).toHaveText(['Personal Workspace'])
    await member.goto(ownerBotUrl)
    await expect(member.getByRole('alert')).toContainText('Workspace Owners and Admins')

    await admin.goto(ownerBotUrl)
    await expect(admin.getByRole('heading', { name: 'Owner Shared Bot' })).toBeVisible()
    const renameCaptured = admin.waitForRequest((request) => {
      return (
        request.method() === 'POST' &&
        new URL(request.url()).pathname.startsWith('/_serverFn/') &&
        request.postData()?.includes('Renamed Shared Bot') === true
      )
    })
    await admin.getByRole('button', { name: 'Edit Bot', exact: true }).click()
    const edit = admin.getByRole('dialog', { name: 'Edit Bot', exact: true })
    await edit.getByLabel('Bot name').fill('Renamed Shared Bot')
    await edit.getByRole('button', { name: 'Save changes', exact: true }).click()
    const renameWrite = await renameCaptured
    await expect(admin.getByRole('heading', { name: 'Renamed Shared Bot' })).toBeVisible()
    await admin.goto(installation.url + shared)
    await createBot(admin, 'Admin Shared Bot')
    const botId = new URL(admin.url()).pathname.split('/').filter(Boolean).at(-1) ?? ''
    const bot = await connectBot(app.resource, await issueBotToken(admin, 'Studio runner'))
    clients.push(bot)
    const revealCaptured = admin.waitForRequest((request) => {
      return (
        request.method() === 'POST' &&
        new URL(request.url()).pathname.startsWith('/_serverFn/') &&
        request.postData()?.includes(botId) === true
      )
    })
    await botTokenRow(admin, 'Studio runner')
      .getByRole('button', { name: 'Reveal token for Studio runner' })
      .click()
    const revealRequest = await revealCaptured
    await admin
      .getByRole('dialog', { name: 'Bot token', exact: true })
      .getByRole('button', { name: 'Done' })
      .click()
    app.upstream.calls.length = 0
    const search = (client: Awaited<ReturnType<typeof connectBot>>) => {
      return client.callTool({ name: 'patchbay.search', arguments: {} })
    }
    expect((await search(bot)).structuredContent).toEqual({ items: [] })
    expect(app.upstream.calls).toEqual([])

    const accessUrl = `${installation.url}${shared}/connections/${sharedConnection}/access`
    await member.goto(accessUrl)
    await expect(member.getByRole('heading', { name: 'My Clients', exact: true })).toBeVisible()
    await expect(member.getByRole('region', { name: 'Member access', exact: true })).toHaveCount(0)
    await expect(member.getByRole('region', { name: 'Bot access', exact: true })).toHaveCount(0)
    await admin.goto(accessUrl)
    const captured = admin.waitForRequest((request) => {
      return (
        request.method() === 'POST' &&
        new URL(request.url()).pathname.startsWith('/_serverFn/') &&
        request.postData()?.includes(botId) === true
      )
    })
    await setBotGrant(admin, 'Admin Shared Bot', 'All tools')
    const grantWrite = await captured
    const input = grantWrite.postData() ?? ''
    const headers = {
      Origin: installation.url,
      'Content-Type': 'application/json',
      'X-Patchbay-Request': '1',
      'x-tsr-serverFn': 'true',
    }
    const sourceWorkspaceId = shared.split('/').at(-1) ?? ''
    const foreignWorkspaceId = personal.split('/').at(-1) ?? ''
    const renameInput = renameWrite.postData() ?? ''
    const destinationIndex = renameInput.lastIndexOf(sourceWorkspaceId)
    expect(destinationIndex).toBeGreaterThan(renameInput.indexOf(sourceWorkspaceId))
    const foreignMove = await admin.request.post(renameWrite.url(), {
      headers,
      data:
        renameInput.slice(0, destinationIndex) +
        foreignWorkspaceId +
        renameInput.slice(destinationIndex + sourceWorkspaceId.length),
    })
    expect(foreignMove.status()).toBe(404)
    const adminAsForeignBot = await admin.request.post(grantWrite.url(), {
      headers,
      data: input.replaceAll(botId, personalBotId),
    })
    expect(adminAsForeignBot.status(), await adminAsForeignBot.text()).toBe(404)
    const personalId = async (current: typeof page) => {
      await visitWorkspaceDirectory(current)
      const href = await current
        .getByRole('link', { name: 'Personal Workspace (Personal)' })
        .getAttribute('href')

      return href?.split('/').filter(Boolean).at(-1) ?? ''
    }
    const adminPersonalId = await personalId(admin)
    const memberPersonalId = await personalId(member)
    const memberWrite = await member.request.post(grantWrite.url(), {
      headers,
      data: input.replaceAll(adminPersonalId, memberPersonalId),
    })
    expect(memberWrite.status(), await memberWrite.text()).toBe(403)
    const memberRename = await member.request.post(renameWrite.url(), {
      headers,
      data: (renameWrite.postData() ?? '').replaceAll(adminPersonalId, memberPersonalId),
    })
    expect(memberRename.status(), await memberRename.text()).toBe(403)
    const memberReveal = await member.request.post(revealRequest.url(), {
      headers,
      data: (revealRequest.postData() ?? '').replaceAll(adminPersonalId, memberPersonalId),
    })
    expect(memberReveal.status()).toBe(403)
    expect(await memberReveal.text()).not.toContain('pb_bot_')
    expect((await search(bot)).structuredContent).toMatchObject({
      items: [{ connectionId: sharedConnection, toolName: 'search' }],
    })
    const { name: _name, ...target } = observed
    const result = await bot.callTool({
      name: 'patchbay.call',
      arguments: { ...target, arguments: { query: 'Shared scope' } },
    })
    expect(result.content).toHaveLength(1)
    expect(app.upstream.calls.filter(({ method }) => method === 'tools/call')).toMatchObject([
      { authorization: 'Bearer Studio MCP' },
    ])

    await admin.goto(`${installation.url}/activity`)
    const activityTable = admin.getByRole('table', { name: 'Activity calls' })
    const botCall = activityTable.getByRole('row').filter({ hasText: 'Admin Shared Bot' })
    await expect(botCall.getByText('Completed', { exact: true })).toBeVisible()
    await botCall.getByRole('button', { name: /Details for search/ }).click()
    await expect(
      activityTable.getByText('127.0.0.1', { exact: true }).filter({ visible: true }),
    ).toBeVisible()
    await expect(activityTable).not.toContainText('Shared scope')
    await member.goto(`${installation.url}/activity`)
    await expect(member.getByText('No recent tool calls in this view.')).toBeVisible()
    await expect(member.getByText('Admin Shared Bot')).toHaveCount(0)

    const human = await connectHumanClient(page, app.resource, { connectionName: 'Owner MCP' })
    clients.push(human)
    app.upstream.calls.length = 0
    expect((await search(human)).structuredContent).toMatchObject({
      items: [{ connectionId: personalConnection, toolName: 'search' }],
    })
    await expect(
      human.callTool({
        name: 'patchbay.call',
        arguments: { ...target, arguments: { query: 'Bot grant' } },
      }),
    ).rejects.toMatchObject({ data: { code: 'TOOL_UNAVAILABLE' } })
    expect(
      app.upstream.calls.every(({ authorization }) => authorization === 'Bearer Owner MCP'),
    ).toBe(true)

    await page.goto(accessUrl)
    await setBotGrant(page, 'Admin Shared Bot', 'Read-only')
    expect((await search(bot)).structuredContent).toEqual({ items: [] })
    await visitPersonalWorkspace(member)
    await createBot(member, 'Member Personal Bot')
    await expect(member.getByRole('heading', { name: 'Member Personal Bot' })).toBeVisible()
  } finally {
    await Promise.all(clients.map((client) => client.close()))
    await adminContext.close()
    await memberContext.close()
    await app.close()
  }
})
