import { randomBytes } from 'node:crypto'
import type { Client } from '@modelcontextprotocol/client'
import { clientGrantSavePath, connectionInventoryOutputSchema } from '@patchbay/contracts'
import type { Page } from '@playwright/test'
import { openClientEditor } from './client-controls.js'
import { finishWorkspaceInvitation, friend, operator } from './github-fixture.js'
import { createInstallation, expect, test as installationTest } from './installation.js'
import { readInvitationLink, selectInvitationRole } from './invitation-controls.js'
import {
  assertToolDenied,
  connectMcp,
  createGrantStudio,
  delegate,
  delegateRetained,
  findTool,
  personalClient,
  personalInstallation,
  selectConsentTool,
  workspaceConnectionSettings,
} from './personal-mcp-fixture.js'
import { createPostgresDatabase, postgresBin } from './postgres-installation.js'
import { visitPersonalWorkspace } from './workspace-navigation.js'

async function inviteMember(
  owner: Page,
  member: Page,
  workspaceUrl: string,
  connectionName: string,
) {
  await owner.goto(workspaceUrl)
  await owner.getByRole('button', { name: 'Invite member' }).click()
  await owner.getByLabel('Recipient email').fill(friend.email)
  await selectInvitationRole(owner, 'Workspace Member')
  await owner.getByRole('checkbox', { name: connectionName, exact: true }).check()
  await owner.getByRole('radio', { name: 'All tools', exact: true }).check()
  await owner.getByRole('button', { name: 'Create invitation' }).click()
  await member.goto(await readInvitationLink(owner))
  await member.getByRole('button', { name: 'Continue with GitHub' }).click()
  await finishWorkspaceInvitation(member, workspaceUrl)
}

async function removeMember(owner: Page, workspaceUrl: string) {
  await owner.goto(workspaceUrl)
  const row = owner
    .getByRole('table', { name: 'Workspace members' })
    .getByRole('row')
    .filter({ has: owner.getByRole('cell', { name: friend.login, exact: true }) })
  await row.getByRole('button', { name: 'Remove member' }).click()
  await owner.getByRole('alertdialog').getByRole('button', { name: 'Remove member' }).click()
  await expect(row).toHaveCount(0)
}

async function expectInventory(client: Client, names: string[]) {
  const result = await client.callTool({
    name: 'patchbay.search',
    arguments: { kind: 'connections' },
  })
  const { connections } = connectionInventoryOutputSchema.parse(result.structuredContent)
  expect(connections.map(({ connectionName }) => connectionName).sort()).toEqual([...names].sort())
}

async function invoke(client: Client, target: Awaited<ReturnType<typeof findTool>>) {
  const result = await client.callTool({
    name: 'patchbay.call',
    arguments: { ...target, arguments: {} },
  })
  expect(result.content).toEqual([{ type: 'text', text: 'Selected account result' }])
}

async function expectDepartedToolUnavailable(
  client: Client,
  target: Awaited<ReturnType<typeof findTool>>,
) {
  await expect(
    client.callTool({
      name: 'patchbay.search',
      arguments: { connectionId: target.connectionId },
    }),
  ).rejects.toMatchObject({ data: { code: 'TOOL_UNAVAILABLE' } })
  await assertToolDenied(client, target)
}

async function setupOffboarding(
  installation: Awaited<ReturnType<typeof createInstallation>>,
  app: Awaited<ReturnType<typeof personalInstallation>>,
  owner: Page,
  member: Page,
) {
  const { url } = installation
  await app.claim(owner)
  await app.github.intercept(member.context())
  app.github.select(friend)
  app.upstream.controls.tools = [
    { name: 'search', inputSchema: { type: 'object', properties: {} } },
    { name: 'fetch', inputSchema: { type: 'object', properties: {} } },
  ]

  const studio = await createGrantStudio(owner, 'Design Studio')
  const teamSettings = workspaceConnectionSettings('Studio Notes', 'studio-notes')
  const response = await owner.request.post(`${url}/api${studio}/connections`, {
    headers: app.headers,
    data: {
      ...teamSettings,
      credential: {
        ...teamSettings.credential,
        teamControl: { resource: 'Design Studio notes', independent: true },
      },
    },
  })
  expect(response.status(), await response.text()).toBe(201)
  const saved = await response.json()
  const teamId = String(saved.id)
  const teamUrl = `${url}${studio}/connections/${teamId}`
  await app.probe(owner, { url: `${url}/api${studio}/connections/${teamId}` })
  await owner.goto(`${teamUrl}/access`)
  const ownerGrant = owner
    .getByRole('table', { name: 'Member Connection Grants' })
    .getByRole('row')
    .filter({ hasText: operator.login })
  await ownerGrant.getByRole('button', { name: 'Edit grant' }).click()
  await owner.getByRole('radio', { name: 'All tools', exact: true }).check()
  await owner.getByRole('button', { name: 'Save grant' }).click()
  await expect(ownerGrant).toContainText('All tools')

  const studioUrl = url + studio
  await inviteMember(owner, member, studioUrl, 'Studio Notes')
  const other = await createGrantStudio(owner, 'Research Studio')
  const otherNotes = await app.connect(owner, other, 'Research Notes', 'research-notes')
  await app.probe(owner, otherNotes)
  await inviteMember(owner, member, url + other, 'Research Notes')

  await visitPersonalWorkspace(member)
  const personal = await app.connect(
    member,
    new URL(member.url()).pathname,
    'Personal Notes',
    'personal-notes',
  )
  await app.probe(member, personal)

  return { personal, otherNotes, studioUrl, teamUrl, teamId }
}

const test = installationTest.extend<{
  backend: 'SQLite' | 'PostgreSQL'
  offboarding: Awaited<ReturnType<typeof setupOffboarding>> & {
    member: Page
    authorize(
      page: Page,
      label: string,
      choices?: ReadonlyArray<readonly [string, string]>,
    ): Promise<{ client: Client; refresh(): Promise<Client> }>
    providerCalls(): Array<{ authorization: string | undefined; toolName: string | undefined }>
    providerRequestCount(): number
    resetProviderCalls(): void
  }
}>({
  backend: ['SQLite', { option: true }],
  offboarding: async ({ backend, page, browser }, use) => {
    const database = backend === 'PostgreSQL' ? await createPostgresDatabase() : undefined
    const installation = await createInstallation(
      database ? { DATABASE_URL: database.url, AUTH_SECRET: randomBytes(32).toString('hex') } : {},
    )
    const memberContext = await browser.newContext()
    const member = await memberContext.newPage()
    const connections: Client[] = []
    const registrations: Awaited<ReturnType<typeof personalClient>>[] = []
    try {
      const { url } = installation
      const resource = `${url}/mcp`
      const app = await personalInstallation(installation)
      try {
        const setup = await setupOffboarding(installation, app, page, member)
        async function connect(token: string) {
          const client = await connectMcp(resource, token)
          connections.push(client)

          return client
        }

        await use({
          ...setup,
          member,
          async authorize(page, label, choices) {
            const registration = await personalClient(url, label)
            registrations.push(registration)
            const tokens = choices
              ? await delegate(page, registration, resource, false, async () => {
                  for (const [connection, tool] of choices) {
                    await selectConsentTool(page, connection, tool)
                  }
                })
              : await delegateRetained(
                  page,
                  registration,
                  resource,
                  database ?? installation.dataDir,
                )
            const client = await connect(tokens.access_token)

            return {
              client,
              async refresh() {
                const response = await registration.refresh(tokens.refresh_token, resource)
                expect(response.status, await response.clone().text()).toBe(200)
                const rotated: typeof tokens = await response.json()

                return connect(rotated.access_token)
              },
            }
          },
          providerCalls() {
            return app.upstream.calls
              .filter(({ method }) => method === 'tools/call')
              .map(({ authorization, toolName }) => ({ authorization, toolName }))
          },
          providerRequestCount() {
            return app.upstream.calls.length
          },
          resetProviderCalls() {
            app.upstream.calls.length = 0
          },
        })
      } finally {
        await Promise.all(connections.map((client) => client.close()))
        await Promise.all(registrations.map((client) => client.close()))
        await app.close()
      }
    } finally {
      await memberContext.close()
      await installation.dispose()
      await database?.dispose()
    }
  },
})

for (const backend of ['SQLite', 'PostgreSQL'] as const) {
  test.describe(backend, () => {
    test.use({ backend })
    test.beforeEach(() => {
      test.skip(backend === 'PostgreSQL' && !postgresBin, 'Set PATCHBAY_TEST_POSTGRES_BIN.')
      test.setTimeout(90_000)
    })

    test('Client offboarding clears scoped grants through rejoining and explicit regrant', async ({
      page,
      offboarding,
    }) => {
      const { member, teamId, teamUrl, studioUrl, personal, otherNotes, authorize } = offboarding
      const { client: laptop } = await authorize(member, 'Notes Laptop', [
        ['Personal Notes', 'search'],
        ['Research Notes', 'search'],
        ['Studio Notes', 'search'],
      ])
      const { client: tablet } = await authorize(member, 'Notes Tablet', [
        ['Personal Notes', 'fetch'],
        ['Research Notes', 'fetch'],
        ['Studio Notes', 'fetch'],
      ])
      const { client: phone, refresh } = await authorize(member, 'Notes Phone', [
        ['Personal Notes', 'search'],
      ])
      const { client: ownerClient } = await authorize(page, 'Owner Notes', [
        ['Studio Notes', 'search'],
      ])
      const studioFetch = await findTool(tablet, teamId, 'fetch')
      const clients = [
        {
          client: laptop,
          personal: await findTool(laptop, personal.connectionId, 'search'),
          other: await findTool(laptop, otherNotes.connectionId, 'search'),
          studio: await findTool(laptop, teamId, 'search'),
        },
        {
          client: tablet,
          personal: await findTool(tablet, personal.connectionId, 'fetch'),
          other: await findTool(tablet, otherNotes.connectionId, 'fetch'),
          studio: studioFetch,
        },
      ]
      const ownerTool = await findTool(ownerClient, teamId, 'search')
      offboarding.resetProviderCalls()
      for (const { client, studio } of clients) {
        await expectInventory(client, ['Personal Notes', 'Research Notes', 'Studio Notes'])
        await invoke(client, studio)
      }
      await expectInventory(phone, ['Personal Notes'])
      await expectDepartedToolUnavailable(phone, studioFetch)
      expect(offboarding.providerCalls()).toEqual([
        { authorization: 'Bearer studio-notes', toolName: 'search' },
        { authorization: 'Bearer studio-notes', toolName: 'fetch' },
      ])

      async function expectRemainingAccess() {
        offboarding.resetProviderCalls()
        for (const { client, studio, personal, other } of clients) {
          await expectInventory(client, ['Personal Notes', 'Research Notes'])
          await expectDepartedToolUnavailable(client, studio)
          await invoke(client, personal)
          await invoke(client, other)
        }
        await expectInventory(phone, ['Personal Notes'])
        await expectDepartedToolUnavailable(phone, studioFetch)
        await expectInventory(ownerClient, ['Studio Notes'])
        await invoke(ownerClient, ownerTool)
        expect(offboarding.providerCalls()).toEqual([
          { authorization: 'Bearer personal-notes', toolName: 'search' },
          { authorization: 'Bearer research-notes', toolName: 'search' },
          { authorization: 'Bearer personal-notes', toolName: 'fetch' },
          { authorization: 'Bearer research-notes', toolName: 'fetch' },
          { authorization: 'Bearer studio-notes', toolName: 'search' },
        ])
      }

      const staleDrafts = [
        { editor: await member.context().newPage(), label: 'Notes Laptop', initialTools: 1 },
        { editor: await member.context().newPage(), label: 'Notes Phone', initialTools: 0 },
      ]
      let resumeSave = () => {}
      const heldSave = new Promise<void>((resolve) => {
        resumeSave = resolve
      })
      const grantSaveUrl = `**${clientGrantSavePath}`
      try {
        for (const { editor, label, initialTools } of staleDrafts) {
          await editor.goto(`${teamUrl}/access`)
          const row = editor.getByRole('row').filter({ hasText: label })
          await expect(row).toContainText(`${initialTools} of 2 tools`)
          await row.getByRole('button', { name: 'Edit grant' }).click()
          await editor.getByRole('checkbox', { name: 'fetch', exact: true }).check()
          await editor.route(grantSaveUrl, async (route) => {
            await heldSave
            await route.continue()
          })
          await Promise.all([
            editor.waitForRequest(grantSaveUrl),
            editor.getByRole('button', { name: 'Save grant' }).click(),
          ])
        }

        await removeMember(page, studioUrl)
        await test.step('removed', expectRemainingAccess)
        await inviteMember(page, member, studioUrl, 'Studio Notes')
        await test.step('rejoined', expectRemainingAccess)

        offboarding.resetProviderCalls()
        const responses = Promise.all(
          staleDrafts.map(async ({ editor, label }) => {
            const response = await editor.waitForResponse(grantSaveUrl)
            expect(response.status(), label).toBe(409)
            expect(await response.json()).toMatchObject({ error: { code: 'CLIENT_GRANT_CHANGED' } })
          }),
        )
        resumeSave()
        await responses
        await expectInventory(phone, ['Personal Notes'])
        await expectDepartedToolUnavailable(phone, studioFetch)
        expect(offboarding.providerRequestCount()).toBe(0)
      } finally {
        resumeSave()
        await Promise.all(staleDrafts.map(({ editor }) => editor.close()))
      }

      await member.goto(`${teamUrl}/access`)
      const grants = member.getByRole('table', { name: 'Client Connection Grants' })
      const laptopRow = grants.getByRole('row').filter({ hasText: 'Notes Laptop' })
      const tabletRow = grants.getByRole('row').filter({ hasText: 'Notes Tablet' })
      const phoneRow = grants.getByRole('row').filter({ hasText: 'Notes Phone' })
      await expect(laptopRow).toContainText('0 of 2 tools')
      await expect(tabletRow).toContainText('0 of 2 tools')
      await expect(phoneRow).toContainText('0 of 2 tools')
      await phoneRow.getByRole('button', { name: 'Edit grant' }).click()
      await member.getByRole('checkbox', { name: 'fetch', exact: true }).check()
      await member.getByRole('button', { name: 'Save grant' }).click()
      await expect(phoneRow).toContainText('1 of 2 tools')

      offboarding.resetProviderCalls()
      await expectInventory(phone, ['Personal Notes', 'Studio Notes'])
      const fetch = await findTool(phone, teamId, 'fetch')
      await invoke(phone, fetch)
      await assertToolDenied(phone, ownerTool)
      for (const { client, studio } of clients) {
        await expectInventory(client, ['Personal Notes', 'Research Notes'])
        await expectDepartedToolUnavailable(client, studio)
      }
      expect(offboarding.providerCalls()).toEqual([
        { authorization: 'Bearer studio-notes', toolName: 'fetch' },
      ])

      const refreshed = await refresh()
      await expectInventory(refreshed, ['Personal Notes', 'Studio Notes'])
      await invoke(refreshed, fetch)
      await assertToolDenied(refreshed, ownerTool)
    })

    test('Client offboarding excludes the departed Workspace from retained Clients through rejoining', async ({
      page,
      offboarding,
    }) => {
      const { member, teamId, studioUrl, personal, otherNotes, authorize } = offboarding
      const { client: following, refresh } = await authorize(member, 'Following Notes')
      const { client: manual } = await authorize(member, 'Manual Notes')
      const automatic = 'Include newly joined Shared Workspaces'
      const studioName = 'Design Studio (Shared)'
      const studioSearch = await findTool(following, teamId, 'search')
      const personalSearch = await findTool(following, personal.connectionId, 'search')
      const otherSearch = await findTool(following, otherNotes.connectionId, 'search')

      await member.goto(new URL('/clients', studioUrl).href)
      const editor = await openClientEditor(member, 'Manual Notes')
      const includeNew = editor.getByRole('checkbox', { name: automatic })
      await expect(includeNew).toBeChecked()
      await includeNew.click()
      await expect(includeNew).not.toBeChecked()
      await expect(editor.getByRole('checkbox', { name: studioName })).toBeChecked()

      offboarding.resetProviderCalls()
      for (const client of [following, manual]) {
        await expectInventory(client, ['Personal Notes', 'Research Notes', 'Studio Notes'])
        await invoke(client, studioSearch)
      }
      expect(offboarding.providerCalls()).toEqual([
        { authorization: 'Bearer studio-notes', toolName: 'search' },
        { authorization: 'Bearer studio-notes', toolName: 'search' },
      ])

      await removeMember(page, studioUrl)
      await inviteMember(page, member, studioUrl, 'Studio Notes')
      const refreshed = await refresh()
      offboarding.resetProviderCalls()
      for (const client of [following, manual, refreshed]) {
        await expectInventory(client, ['Personal Notes', 'Research Notes'])
        await expectDepartedToolUnavailable(client, studioSearch)
        await invoke(client, personalSearch)
        await invoke(client, otherSearch)
      }
      expect(offboarding.providerCalls()).toEqual(
        [following, manual, refreshed].flatMap(() => [
          { authorization: 'Bearer personal-notes', toolName: 'search' },
          { authorization: 'Bearer research-notes', toolName: 'search' },
        ]),
      )

      await member.goto(new URL('/clients', studioUrl).href)
      await openClientEditor(member, 'Following Notes')
      await expect(includeNew).toBeChecked()
      await expect(editor.getByRole('checkbox', { name: studioName })).not.toBeChecked()
    })
  })
}
