import { randomBytes } from 'node:crypto'
import type { Client } from '@modelcontextprotocol/client'
import type { Page } from '@playwright/test'
import { openClientGrantAction } from './client-controls.js'
import { friend, operator } from './github-fixture.js'
import { createInstallation, expect, test as installationTest } from './installation.js'
import { readInvitationLink, selectInvitationRole } from './invitation-controls.js'
import { assertToolDenied, findTool, workspaceConnectionSettings } from './personal-mcp-fixture.js'
import { createPostgresDatabase, postgresBin } from './postgres-installation.js'
import {
  consentWorkspaceOAuth,
  startWorkspaceOAuth,
  upstreamOAuthFixture,
} from './upstream-oauth.js'
import {
  connectHumanClient,
  createSharedWorkspace,
  workspaceInstallation,
} from './workspace-installation.js'
import { visitPersonalWorkspace, visitWorkspaceAppSetup } from './workspace-navigation.js'

const test = installationTest.extend<{
  postgresInstallation: {
    installation: Awaited<ReturnType<typeof createInstallation>>
    database: Awaited<ReturnType<typeof createPostgresDatabase>>
  }
}>({
  // biome-ignore lint/correctness/noEmptyPattern: this fixture has no dependencies
  postgresInstallation: async ({}, use) => {
    const database = await createPostgresDatabase()
    try {
      const installation = await createInstallation({
        DATABASE_URL: database.url,
        AUTH_SECRET: randomBytes(32).toString('hex'),
      })
      try {
        await use({ installation, database })
      } finally {
        await installation.dispose()
      }
    } finally {
      await database.dispose()
    }
  },
})

test.beforeEach(() => {
  test.skip(!postgresBin, 'Set PATCHBAY_TEST_POSTGRES_BIN to the PostgreSQL bin directory.')
})

const colleague = { id: 567, login: 'colleague', email: 'colleague@example.test' }
const teammate = { id: 678, login: 'teammate', email: 'teammate@example.test' }

function memberRow(page: Page, name: string) {
  return page
    .getByRole('table', { name: 'Workspace members' })
    .getByRole('row')
    .filter({ has: page.getByRole('cell', { name, exact: true }) })
}

async function removeMember(page: Page, name: string) {
  const row = memberRow(page, name)
  await row.getByRole('button', { name: 'Remove member' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove member' }).click()
  await expect(row).toHaveCount(0)
}

test('PostgreSQL Workspace member removal enforces the current roles', async ({
  browser,
  page,
  postgresInstallation: { installation },
}) => {
  test.setTimeout(90_000)
  const app = await workspaceInstallation(installation)
  const contexts = await Promise.all([
    browser.newContext(),
    browser.newContext(),
    browser.newContext(),
  ])

  try {
    await app.claim(page)
    const workspace = await createSharedWorkspace(page, 'Studio')
    const [admin, peer, member] = await Promise.all(contexts.map((context) => context.newPage()))
    if (!admin || !peer || !member) {
      throw new Error('Expected three member browsers.')
    }

    await app.invite(page, admin, workspace, friend, 'Workspace Admin')
    await app.invite(page, peer, workspace, colleague, 'Workspace Admin')
    await app.invite(page, member, workspace, teammate, 'Workspace Member')
    const url = `${installation.url}${workspace}`
    const api = `${installation.url}/api${workspace}`
    const roster = await page.request.get(`${api}/members`)
    const { members } = await roster.json()
    function memberId(name: string) {
      const entry = members.find((candidate: { name: string }) => candidate.name === name)
      expect(entry?.id).toBeTruthy()

      return String(entry.id)
    }

    await admin.goto(url)
    await expect(
      memberRow(admin, teammate.login).getByRole('button', { name: 'Remove member' }),
    ).toBeVisible()
    for (const name of [operator.login, friend.login, colleague.login]) {
      await expect(memberRow(admin, name)).toBeVisible()
      await expect(
        memberRow(admin, name).getByRole('button', { name: 'Remove member' }),
      ).toHaveCount(0)
    }
    await expect(memberRow(member, friend.login)).toBeVisible()
    await expect(member.getByRole('button', { name: 'Remove member' })).toHaveCount(0)

    const headers = { Origin: installation.url, 'X-Patchbay-Request': '1' }
    for (const [actor, target] of [
      [admin, operator.login],
      [admin, friend.login],
      [admin, colleague.login],
      [member, friend.login],
      [page, operator.login],
    ] as const) {
      const denied = await actor.request.delete(`${api}/members/${memberId(target)}`, { headers })
      expect(denied.status(), await denied.text()).toBe(403)
    }

    await removeMember(admin, teammate.login)
    expect((await member.request.get(api)).status()).toBe(404)
    await page.goto(url)
    await removeMember(page, friend.login)
    expect((await admin.request.get(api)).status()).toBe(404)
    expect((await peer.request.get(api)).status()).toBe(200)
  } finally {
    await Promise.all(contexts.map((context) => context.close()))
    await app.close()
  }
})

async function grantAllTools(page: Page, connectionUrl: string, name: string) {
  await page.goto(`${connectionUrl}/access`)
  const row = page
    .getByRole('table', { name: 'Member Connection Grants' })
    .getByRole('row')
    .filter({ hasText: name })
  await row.getByRole('button', { name: 'Edit grant' }).click()
  await page.getByRole('radio', { name: 'All tools', exact: true }).check()
  await page.getByRole('button', { name: 'Save grant' }).click()
  await expect(row.getByText('All tools', { exact: true })).toBeVisible()
}

type OAuthProvider = Awaited<ReturnType<typeof upstreamOAuthFixture>>

async function invoke(client: Client, target: Awaited<ReturnType<typeof findTool>>) {
  const result = await client.callTool({
    name: 'patchbay.call',
    arguments: { ...target, arguments: { query: 'Offboarding fixture' } },
  })
  expect(result.isError).not.toBe(true)
}

async function beginProviderAuthorization(
  page: Page,
  api: string,
  headers: Record<string, string>,
  provider: OAuthProvider,
) {
  const details = await page.request.get(api)
  expect(details.status()).toBe(200)
  const { revision } = await details.json()
  const started = await page.request.post(`${api}/oauth/start`, { headers, data: { revision } })
  expect(started.status(), await started.text()).toBe(200)
  const { authorizationUrl } = await started.json()
  const callback = await provider.callback(authorizationUrl)

  return () => {
    return page.request.post(`${callback.origin}${callback.pathname}/complete`, {
      headers,
      data: { query: callback.search },
    })
  }
}

test('PostgreSQL removal pauses member OAuth and preserves eligible access for independently scoped Clients', async ({
  browser,
  page,
  postgresInstallation: { installation, database },
}) => {
  test.setTimeout(90_000)
  const provider = await upstreamOAuthFixture(true, 'https://mcp.notion.com')
  provider.controls.scope = 'default'
  provider.controls.account = 'departing'
  const clients: Client[] = []

  try {
    const app = await workspaceInstallation(installation, provider)
    const departingContext = await browser.newContext()
    const inviteeContext = await browser.newContext()
    const rejoiningContext = await browser.newContext()
    try {
      const headers = { Origin: installation.url, 'X-Patchbay-Request': '1' }
      await app.claim(page)
      const workspace = await createSharedWorkspace(page, 'Studio')
      const other = await createSharedWorkspace(page, 'Other Workspace')
      const root = `${installation.url}/api${workspace}`
      const departing = await departingContext.newPage()
      await app.invite(page, departing, workspace, friend, 'Workspace Admin')
      await app.invite(page, departing, other, friend, 'Workspace Admin')
      await visitPersonalWorkspace(departing)
      const personal = new URL(departing.url()).pathname
      const teamEndpoint = 'https://team.example.test/mcp'
      const personalId = await app.connect(departing, personal, 'Personal service', teamEndpoint)
      const otherId = await app.connect(departing, other, 'Other service', teamEndpoint)
      await app.probe(departing, personal, personalId)
      await app.probe(departing, other, otherId)
      await grantAllTools(page, `${installation.url}${other}/connections/${otherId}`, friend.login)

      const team = await departing.request.post(`${root}/connections`, {
        headers,
        data: {
          ...workspaceConnectionSettings('Team service', 'team-service'),
          endpoint: teamEndpoint,
          credential: {
            type: 'bearer',
            secret: 'team-service',
            teamControl: { resource: 'Studio records', independent: true },
          },
        },
      })
      expect(team.status(), await team.text()).toBe(201)
      const { id: teamId } = await team.json()
      await app.probe(departing, workspace, teamId)
      const oauthPath = await startWorkspaceOAuth(
        departing,
        `${installation.url}${workspace}`,
        'Member delegated service',
        'Notion',
        provider,
      )
      await departing.getByRole('button', { name: 'Confirm Connection' }).click()
      await expect(departing.getByText('Connected with OAuth')).toBeVisible()
      const oauthId = oauthPath.split('/').at(-1) ?? ''
      await app.probe(departing, workspace, oauthId)
      for (const path of [oauthPath, `${workspace}/connections/${teamId}`]) {
        for (const name of [operator.login, friend.login]) {
          await grantAllTools(page, `${installation.url}${path}`, name)
        }
      }

      const automation = await connectHumanClient(
        page,
        app.resource,
        {
          connectionNames: ['Member delegated service', 'Team service'],
        },
        'Studio automation',
      )
      clients.push(automation)

      const formerClient = await connectHumanClient(departing, app.resource, { retained: database })
      clients.push(formerClient)
      const ownerClient = await connectHumanClient(page, app.resource, { retained: database })
      clients.push(ownerClient)
      const formerDelegated = await findTool(formerClient, oauthId, 'search')
      const ownerDelegated = await findTool(ownerClient, oauthId, 'search')
      const formerTeam = await findTool(formerClient, teamId, 'search')
      const ownerTeam = await findTool(ownerClient, teamId, 'search')
      const automationDelegated = await findTool(automation, oauthId, 'search')
      const automationTeam = await findTool(automation, teamId, 'search')
      const personalTool = await findTool(formerClient, personalId, 'search')
      const otherTool = await findTool(formerClient, otherId, 'search')
      await invoke(formerClient, formerDelegated)
      await invoke(ownerClient, ownerDelegated)
      await invoke(formerClient, formerTeam)
      await invoke(automation, automationDelegated)
      await invoke(automation, automationTeam)
      expect(provider.resource.calls.filter(({ method }) => method === 'tools/call')).toEqual([
        expect.objectContaining({
          authorization: expect.stringContaining('Bearer access-departing-'),
        }),
        expect.objectContaining({
          authorization: expect.stringContaining('Bearer access-departing-'),
        }),
        expect.objectContaining({
          authorization: expect.stringContaining('Bearer access-departing-'),
        }),
      ])

      await departing.goto(installation.url + workspace)
      await departing.getByRole('button', { name: 'Invite member' }).click()
      await departing.getByLabel('Recipient email').fill(teammate.email)
      await selectInvitationRole(departing, 'Workspace Member')
      await departing.getByRole('button', { name: 'Create invitation' }).click()
      const invitation = await readInvitationLink(departing)
      const invitee = await inviteeContext.newPage()
      app.github.select(teammate)
      await app.github.registerSelected(page, teammate.email)
      await app.github.intercept(inviteeContext)
      await invitee.goto(invitation)
      await invitee.getByRole('button', { name: 'Continue with GitHub' }).click()
      await expect(invitee.getByRole('button', { name: 'Accept invitation' })).toBeVisible()

      await visitWorkspaceAppSetup(departing, installation.url + workspace, 'Notion')
      await departing.getByLabel('Connection name', { exact: true }).fill('Pending provider flow')
      await departing.getByRole('button', { name: 'Set up OAuth' }).click()
      await expect(departing.getByRole('button', { name: 'Sign in with provider' })).toBeVisible()
      const pendingPath = new URL(departing.url()).pathname.replace(/\/authentication$/, '')
      const departingCallback = await beginProviderAuthorization(
        departing,
        `${installation.url}/api${pendingPath}`,
        headers,
        provider,
      )
      const oauthApi = `${installation.url}/api${oauthPath}`
      const complete = await beginProviderAuthorization(page, oauthApi, headers, provider)

      await page.goto(installation.url + workspace)
      provider.controls.holdToken = true
      const completing = complete()
      try {
        await expect.poll(() => provider.held.length).toBe(1)
        await removeMember(page, friend.login)
      } finally {
        provider.controls.holdToken = false
        provider.release()
      }
      const stale = await completing
      expect(stale.ok(), await stale.text()).toBe(false)

      await invitee.getByRole('button', { name: 'Accept invitation' }).click()
      await expect(invitee.getByRole('heading', { name: 'Invitation unavailable' })).toBeVisible()

      provider.traffic.length = 0
      app.upstream.calls.length = 0
      for (const [client, target] of [
        [formerClient, formerDelegated],
        [ownerClient, ownerDelegated],
        [formerClient, formerTeam],
        [automation, automationDelegated],
      ] as const) {
        const search = await client.callTool({
          name: 'patchbay.search',
          arguments: {},
        })
        expect(search.structuredContent).toMatchObject({
          items: expect.not.arrayContaining([
            expect.objectContaining({ connectionId: target.connectionId }),
          ]),
        })
        await assertToolDenied(client, target)
      }
      await invoke(formerClient, personalTool)
      await invoke(formerClient, otherTool)
      await invoke(ownerClient, ownerTeam)
      await invoke(automation, automationTeam)
      expect(
        app.upstream.calls
          .filter(({ method }) => method === 'tools/call')
          .map(({ authorization }) => authorization),
      ).toEqual([
        'Bearer Personal service',
        'Bearer Other service',
        'Bearer team-service',
        'Bearer team-service',
      ])

      const paused = await page.request.get(oauthApi)
      const pausedDetails = await paused.json()
      expect(pausedDetails).toMatchObject({ id: oauthId, paused: true })
      const removedAdmin = await departing.request.post(`${oauthApi}/oauth/start`, {
        headers,
        data: { revision: pausedDetails.revision },
      })
      expect(removedAdmin.status()).toBe(404)
      expect((await complete()).ok()).toBe(false)
      expect(provider.traffic).toEqual([])

      const rejoining = await rejoiningContext.newPage()
      await app.invite(page, rejoining, workspace, friend, 'Workspace Admin')
      expect((await departing.request.get(root)).status()).toBe(200)
      expect((await departingCallback()).ok()).toBe(false)
      expect(provider.traffic).toEqual([])
      await invitee.goto(invitation)
      await expect(invitee.getByRole('heading', { name: 'Invitation unavailable' })).toBeVisible()

      provider.controls.account = 'replacement'
      await page.goto(`${installation.url}${oauthPath}/authentication`)
      await consentWorkspaceOAuth(page, provider)
      await page.getByRole('button', { name: 'Confirm Connection' }).click()
      await expect(page.getByText('Connected with OAuth')).toBeVisible()
      await app.probe(page, workspace, oauthId)
      const repaired = await findTool(ownerClient, oauthId, 'search')
      expect(repaired.toolId).toBe(ownerDelegated.toolId)
      await invoke(ownerClient, repaired)
      await page.goto(`${installation.url}${oauthPath}/access`)
      const automationGrant = page
        .getByRole('table', { name: 'Client Connection Grants' })
        .getByRole('row', { name: /Studio automation/ })
      await openClientGrantAction(automationGrant)
      await page.getByRole('checkbox', { name: 'search', exact: true }).check()
      await page.getByRole('button', { name: 'Save grant' }).click()
      await expect(automationGrant).toContainText('1 of 1 tools')
      await invoke(automation, repaired)
      expect(
        provider.resource.calls.filter(({ method }) => method === 'tools/call').at(-1),
      ).toMatchObject({
        authorization: expect.stringContaining('Bearer access-replacement-'),
      })
      await assertToolDenied(formerClient, repaired)
    } finally {
      await Promise.all(clients.map((client) => client.close()))
      await Promise.all([
        departingContext.close(),
        inviteeContext.close(),
        rejoiningContext.close(),
        app.close(),
      ])
    }
  } finally {
    await provider.close()
  }
})

test('PostgreSQL static repair verifies the replacement before resuming the Connection', async ({
  browser,
  page,
  postgresInstallation: { installation, database },
}) => {
  test.setTimeout(75_000)
  const app = await workspaceInstallation(installation)
  const departingContext = await browser.newContext()
  try {
    await app.claim(page)
    const workspace = await createSharedWorkspace(page, 'Studio')
    const departing = await departingContext.newPage()
    await app.invite(page, departing, workspace, friend, 'Workspace Admin')
    const id = await app.connect(departing, workspace, 'Member supplied')
    await app.probe(departing, workspace, id)
    const path = `${workspace}/connections/${id}`
    const api = `${installation.url}/api${path}`
    await grantAllTools(page, installation.url + path, operator.login)
    const client = await connectHumanClient(page, app.resource, { retained: database })
    try {
      const target = await findTool(client, id, 'search')
      await invoke(client, target)
      await page.goto(installation.url + workspace)
      await removeMember(page, friend.login)
      const paused = await page.request.get(api)
      expect(paused.status()).toBe(200)
      const details = await paused.json()
      expect(details).toMatchObject({ id, paused: true })

      const headers = { Origin: installation.url, 'X-Patchbay-Request': '1' }
      const replacement = {
        ...workspaceConnectionSettings(details.name, 'replacement'),
        revision: details.revision,
      }
      app.upstream.calls.length = 0
      await assertToolDenied(client, target)
      const retarget = await page.request.patch(api, {
        headers,
        data: { ...replacement, endpoint: 'https://mcp.notion.com/other' },
      })
      expect(retarget.status()).toBe(409)
      expect(app.upstream.calls).toEqual([])

      app.upstream.controls.mode = 'unauthorized'
      const rejected = await page.request.patch(api, { headers, data: replacement })
      expect(rejected.ok()).toBe(false)
      expect(app.upstream.calls).toContainEqual(
        expect.objectContaining({ authorization: 'Bearer replacement' }),
      )
      const afterRejection = await page.request.get(api)
      expect(await afterRejection.json()).toMatchObject({
        id,
        paused: true,
        revision: details.revision,
      })
      await assertToolDenied(client, target)

      app.upstream.controls.mode = 'normal'
      const repaired = await page.request.patch(api, { headers, data: replacement })
      expect(repaired.status(), await repaired.text()).toBe(200)
      expect(await repaired.json()).toMatchObject({ id, paused: false })
      await app.probe(page, workspace, id)
      const current = await findTool(client, id, 'search')
      expect(current.toolId).toBe(target.toolId)
      expect(current.definitionFingerprint).not.toBe(target.definitionFingerprint)
      await invoke(client, current)
      expect(app.upstream.calls.at(-1)).toMatchObject({
        method: 'tools/call',
        authorization: 'Bearer replacement',
      })
    } finally {
      await client.close()
    }
  } finally {
    await departingContext.close()
    await app.close()
  }
})
