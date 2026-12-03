import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import type { Page } from '@playwright/test'
import { controlledClient } from './consumer-client.js'
import { finishWorkspaceInvitation, githubFixture, operator } from './github-fixture.js'
import { type createInstallation, expect } from './installation.js'
import { readInvitationLink, selectInvitationRole } from './invitation-controls.js'
import { upstreamFixture } from './upstream.js'
import type { upstreamOAuthFixture } from './upstream-oauth.js'
import { visitPersonalWorkspace, visitWorkspaceDirectory } from './workspace-navigation.js'

const workspaceHeaders = (origin: string) => {
  return {
    Origin: origin,
    'X-Patchbay-Request': '1',
  }
}

export async function botInstallation(
  installation: Awaited<ReturnType<typeof createInstallation>>,
  notionOAuth?: Awaited<ReturnType<typeof upstreamOAuthFixture>>,
  retainedLauncher?: string,
  notionRestOrigin?: string,
) {
  const { url: origin } = installation
  const codeFile = join(installation.directory, 'bot-test-setup')
  const setup = await installation
    .launch(
      ['operator', 'setup', '--data-dir', installation.dataDir, '--output', codeFile],
      false,
      undefined,
      {},
      retainedLauncher,
    )
    .result()
  expect(setup.code, setup.stderr).toBe(0)
  await installation.advanceClock(0)
  const github = await githubFixture(origin)
  const upstream = await upstreamFixture()
  const transport = fileURLToPath(new URL('./fixtures/notion-transport.mjs', import.meta.url))
  const dispatcher = fileURLToPath(new URL('./fixtures/bot-dispatch-gate.mjs', import.meta.url))
  const dispatchGate = join(installation.directory, 'bot-final-dispatch')
  const releaseDispatch = () => rm(dispatchGate, { force: true })
  const serve = (
    flags: string[] = [],
    preload?: string,
    launcher?: string,
    dataDir = installation.dataDir,
  ) => {
    return installation.launch(
      [
        'serve',
        '--data-dir',
        dataDir,
        '--port',
        String(installation.port),
        '--origin',
        origin,
        '--dev-consumer-oauth',
        ...flags,
      ],
      false,
      undefined,
      {
        ...github.environment,
        PATCHBAY_APP_OWNER_GITHUB_ID: String(operator.id),
        NODE_OPTIONS: `${github.environment.NODE_OPTIONS} --import ${transport} --import ${dispatcher}${preload ? ` --import ${preload}` : ''}`,
        PATCHBAY_TEST_NOTION_ORIGIN:
          notionOAuth?.transportOrigin ?? new URL(upstream.endpoint).origin,
        PATCHBAY_TEST_NOTION_REST_ORIGIN: notionRestOrigin ?? '',
        PATCHBAY_TEST_TEAM_ORIGIN: new URL(upstream.endpoint).origin,
        PATCHBAY_TEST_BOT_DNS_GATE: dispatchGate,
      },
      launcher,
    )
  }
  let server = serve([], undefined, retainedLauncher)
  try {
    await server.ready()
  } catch (error) {
    await upstream.close()
    await github.close()

    throw error
  }

  return {
    github,
    upstream,
    resource: `${origin}/mcp`,
    output: () => server.output(),
    launch: serve,
    launchRestored: (dataDir: string, flags: string[] = []) => {
      return serve(flags, undefined, undefined, dataDir)
    },
    stop: () => server.stop(),
    async invite(
      inviter: Page,
      invitee: Page,
      workspace: string,
      account: Parameters<typeof github.select>[0],
      role: 'Workspace Admin' | 'Workspace Member',
    ) {
      await inviter.goto(origin + workspace)
      await inviter.getByRole('button', { name: 'Invite member' }).click()
      await inviter.getByLabel('Recipient email').fill(account.email)
      await selectInvitationRole(inviter, role)
      await inviter.getByRole('button', { name: 'Create invitation' }).click()
      const invitationUrl = await readInvitationLink(inviter)
      github.select(account)
      await github.intercept(invitee.context())
      await invitee.goto(invitationUrl)
      await invitee.getByRole('button', { name: 'Continue with GitHub' }).click()
      await finishWorkspaceInvitation(invitee, origin + workspace)
    },
    async holdFinalDispatch(lookup = 4) {
      await writeFile(`${dispatchGate}.count`, '0')
      await writeFile(dispatchGate, String(lookup))

      return {
        reached: async () => {
          await expect
            .poll(async () => Number(await readFile(`${dispatchGate}.count`, 'utf8')))
            .toBe(lookup)
        },
        release: releaseDispatch,
      }
    },
    async claim(page: Page) {
      await github.intercept(page.context())
      await page.goto(`${origin}/setup`)
      await page
        .getByLabel('Setup code', { exact: true })
        .fill((await readFile(codeFile, 'utf8')).trim())
      await page.getByRole('button', { name: 'Continue with GitHub' }).click()
      await page.getByRole('button', { name: 'Confirm Installation Operator' }).click()
      await visitPersonalWorkspace(page)

      return new URL(page.url()).pathname
    },
    async connect(
      page: Page,
      workspace: string,
      name: string,
      endpoint = 'https://mcp.notion.com/mcp',
    ) {
      const response = await page.request.post(`${origin}/api${workspace}/connections`, {
        headers: workspaceHeaders(origin),
        data: {
          name,
          providerName: name,
          endpoint,
          network: 'public',
          allowPlaintextCredentials: false,
          protocolVersion: '2026-07-28',
          credential: { type: 'bearer', secret: name },
        },
      })
      expect(response.status(), await response.text()).toBe(201)
      const { id } = await response.json()

      return String(id)
    },
    async probe(page: Page, workspace: string, connectionId: string) {
      const response = await page.request.post(
        `${origin}/api${workspace}/connections/${connectionId}/probe`,
        { headers: workspaceHeaders(origin), data: {} },
      )
      expect(response.status(), await response.text()).toBe(200)
      const { tools } = (await response.json()) as {
        tools: Array<{ id: string; fingerprint: string; name: string }>
      }

      return tools.map(({ id, fingerprint, name }) => {
        return {
          connectionId,
          toolId: id,
          definitionFingerprint: fingerprint,
          name,
        }
      })
    },
    async restart(flags: string[] = []) {
      await server.stop()
      server = serve(flags)
      await server.ready()
    },
    async close() {
      await releaseDispatch()
      upstream.release()
      await github.close()
      await upstream.close()
    },
  }
}

export async function connectBot(resource: string, token: string) {
  const mcp = new Client({ name: 'Bot fixture', version: '1' })
  await mcp.connect(
    new StreamableHTTPClientTransport(new URL(resource), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  )

  return mcp
}

export async function authorizeNotionConnection(
  page: Page,
  workspace: string,
  upstream: Awaited<ReturnType<typeof upstreamOAuthFixture>>,
) {
  await page.context().route(`${upstream.origin}/**`, async (route) => {
    const requested = new URL(route.request().url())
    expect(requested.pathname).toBe('/authorize')
    const callback = await upstream.callback(requested.href)
    await route.fulfill({
      contentType: 'text/html',
      body: `<a href="${callback.href.replaceAll('&', '&amp;')}">Approve fixture access</a>`,
    })
  })
  await page
    .getByRole('navigation', { name: 'Workspace resources' })
    .getByRole('link', { name: 'Connections', exact: true })
    .click()
  await page.getByRole('link', { name: 'Add Connection', exact: true }).click()
  await page.getByRole('link', { name: 'Notion', exact: true }).click()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByRole('button', { name: 'Continue to Notion', exact: true }).click()
  await page.getByRole('link', { name: 'Approve fixture access' }).click()
  await expect(page).toHaveURL((url) => {
    return (
      url.pathname.startsWith(`${workspace}/connections/`) &&
      url.pathname.endsWith('/authentication') &&
      url.searchParams.has('upstreamAttempt')
    )
  })
  const id = new URL(page.url()).pathname.split('/').filter(Boolean).at(-2)

  if (!id) {
    throw new Error('The fixture did not configure a Notion Connection.')
  }

  await page.getByRole('button', { name: 'Confirm and use this account' }).click()
  await expect(page.getByRole('button', { name: 'Refresh tools' })).toBeVisible()

  return id
}

export async function issueHumanToken(page: Page, resource: string) {
  const origin = new URL(resource).origin
  const client = await controlledClient(
    origin,
    'Human fixture client',
    'none',
    true,
    'mcp',
    fetch,
    'localhost',
  )
  try {
    const authorization = client.authorization(resource)
    await page.goto(authorization.url)
    await page.getByRole('button', { name: 'Authorize client', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Client callback received' })).toBeVisible()
    const callback = client.callbacks.at(-1)
    expect(callback?.searchParams.get('state')).toBe(authorization.state)
    const response = await client.exchange(
      callback?.searchParams.get('code') ?? '',
      authorization.verifier,
      resource,
    )
    expect(response.status).toBe(200)
    const { access_token: token } = await response.json()

    return String(token)
  } finally {
    await client.close()
  }
}

export async function connectHumanClient(page: Page, resource: string) {
  const token = await issueHumanToken(page, resource)

  return connectBot(resource, token)
}

export async function createBot(page: Page, name: string) {
  await page.getByRole('link', { name: 'Bots', exact: true }).click()
  await page.getByRole('button', { name: 'Create Bot', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Create Bot' })
  await dialog.getByLabel('Bot name').fill(name)
  await dialog.getByRole('button', { name: 'Create Bot', exact: true }).click()
  await expect(page.getByRole('heading', { name })).toBeVisible()
}

export async function issueBotToken(
  page: Page,
  name: string,
  lifetime?: '7 days' | '30 days' | '90 days' | 'Never',
) {
  const delivery = page.waitForResponse((response) => {
    const request = response.request()

    return (
      request.method() === 'POST' &&
      new URL(request.url()).pathname.startsWith('/_serverFn/') &&
      request.postData()?.includes(name) === true
    )
  })
  const dialog = await openBotTokenCreation(page)
  await dialog.getByLabel('Token name').fill(name)
  if (lifetime) {
    const option = dialog.getByRole('radio', { name: lifetime, exact: true })
    if (lifetime === 'Never') {
      await expect(option).toHaveAccessibleDescription(/until it is revoked/)
    }
    await option.check()
  } else {
    await expect(dialog.getByRole('radio', { name: '30 days' })).toBeChecked()
  }
  await dialog.getByRole('button', { name: 'Create token', exact: true }).click()
  expect((await delivery).headers()['cache-control']).toContain('no-store')
  await expect(dialog).toHaveCount(0)

  return revealBotToken(page)
}

export async function revealBotToken(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Bot token', exact: true })
  const secret = dialog.getByRole('textbox', { name: 'Bot token', exact: true })
  await expect(secret).toHaveValue(/^pb_bot_[A-Za-z0-9_-]{43}$/)
  const token = await secret.inputValue()
  await dialog.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(dialog).toHaveCount(0)

  return token
}

export async function openBotTokenCreation(page: Page) {
  await page.getByRole('button', { name: 'Create token', exact: true }).click()

  return page.getByRole('dialog', { name: 'Create token', exact: true })
}

export function botTokenRow(page: Page, name: string) {
  return page
    .getByRole('table', { name: 'Bot tokens' })
    .getByRole('row')
    .filter({
      has: page.getByRole('cell', { name, exact: true }),
    })
}

export async function openBotTokenAction(
  page: Page,
  name: string,
  action: 'Rotate token' | 'Revoke token' | 'Delete token',
) {
  await botTokenRow(page, name)
    .getByRole('button', { name: `Actions for ${name}` })
    .click()
  await page.getByRole('menuitem', { name: action, exact: true }).click()
}

export async function setBotGrant(page: Page, botName: string, mode: 'All tools' | 'Read-only') {
  const row = page
    .getByRole('table', { name: 'Bot Connection Grants' })
    .getByRole('row', { name: new RegExp(botName) })
  await row.getByRole('button', { name: 'Edit grant' }).click()
  await page.getByRole('radio', { name: mode, exact: true }).check()
  await page.getByRole('button', { name: 'Save grant' }).click()
  await expect(row.getByText(mode, { exact: true })).toBeVisible()
}

export async function createSharedWorkspace(page: Page, name: string) {
  await visitWorkspaceDirectory(page)
  await page.getByRole('link', { name: 'Create Shared Workspace' }).click()
  await page.getByLabel('Workspace name').fill(name)
  await page.getByRole('button', { name: 'Create Shared Workspace' }).click()
  await expect(page.getByRole('heading', { name })).toBeVisible()

  return new URL(page.url()).pathname
}
