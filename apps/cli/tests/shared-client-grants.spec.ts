import {
  clientGrantSavePath,
  clientGrantSaveSchema,
  connectionInventoryOutputSchema,
} from '@patchbay/contracts'
import type { Page } from '@playwright/test'
import { openClientGrantAction } from './client-controls.js'
import { friend, operator } from './github-fixture.js'
import { createInstallation, expect, postgresTestStorage, test } from './installation.js'
import {
  assertToolDenied,
  connectMcp,
  createGrantStudio,
  delegate,
  delegateRetained,
  findTool,
  joinGrantStudio,
  openConsentConnection,
  personalClient,
  personalInstallation,
  selectConsentTool,
} from './personal-mcp-fixture.js'
import { createPostgresDatabase, postgresBin } from './postgres-installation.js'
import { visitPersonalWorkspace } from './workspace-navigation.js'

const providerTools = [
  { name: 'search', inputSchema: { type: 'object', properties: {} } },
  { name: 'fetch', inputSchema: { type: 'object', properties: {} } },
]

type FixtureApp = Awaited<ReturnType<typeof personalInstallation>>

async function openMemberGrant(owner: Page, connectionUrl: string, login = friend.login) {
  await owner.goto(`${connectionUrl}/access`)
  const row = owner
    .getByRole('table', { name: 'Member Connection Grants' })
    .getByRole('row')
    .filter({ hasText: login })
  await row.getByRole('button', { name: 'Edit grant' }).click()

  return row
}

async function setMemberGrant(
  owner: Page,
  connectionUrl: string,
  selectedTool?: string,
  login = friend.login,
) {
  const row = await openMemberGrant(owner, connectionUrl, login)
  const mode = selectedTool ? 'Selected tools' : 'All tools'
  await owner.getByRole('radio', { name: mode, exact: true }).check()
  if (selectedTool) {
    await owner.getByRole('checkbox', { name: selectedTool, exact: true }).check()
  }
  await owner.getByRole('button', { name: 'Save grant' }).click()
  await expect(row.getByText(mode, { exact: true })).toBeVisible()
}

async function selectAllCurrentTools(page: Page) {
  const selectAll = page.getByRole('button', { name: 'Select all current tools' })
  await expect(selectAll).toBeVisible()
  await selectAll.click()
}

function connectionInventory(mcp: Awaited<ReturnType<typeof connectMcp>>) {
  return mcp.callTool({ name: 'patchbay.search', arguments: { kind: 'connections' } })
}

function invoke(
  mcp: Awaited<ReturnType<typeof connectMcp>>,
  target: Awaited<ReturnType<typeof findTool>>,
) {
  return mcp.callTool({ name: 'patchbay.call', arguments: { ...target, arguments: {} } })
}

async function openClientToolAccess(page: Page, url: string, label: string) {
  await page.goto(`${url}/clients`)
  await page.getByRole('button', { name: `Actions for ${label}` }).click()
  const edit = page.getByRole('menuitem', { name: 'Edit', exact: true })
  await expect(edit).toBeVisible()
  await edit.click()
  await expect(page).toHaveURL(/\/clients\/[^/]+\/access\/?$/)
}

async function chooseClientConnection(page: Page, workspace: string, connection: string) {
  await page.getByRole('button', { name: 'Add access', exact: true }).click()
  const picker = page.getByRole('dialog', { name: 'Add access', exact: true })
  const workspaceSelect = picker.getByRole('combobox', { name: 'Workspace' })
  if ((await workspaceSelect.textContent())?.trim() !== workspace) {
    await workspaceSelect.click()
    await page.getByRole('option', { name: workspace, exact: true }).click()
  }
  await picker.getByRole('combobox', { name: 'Connection' }).click()
  await page.getByRole('option', { name: connection, exact: true }).click()
  await picker.getByRole('button', { name: 'Choose tools' }).click()
  await expect(page.getByRole('dialog', { name: /Grant tools to/ })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(1)
}

function waitForClientGrantSave(page: Page) {
  return page.waitForResponse(
    (response) => {
      const { pathname } = new URL(response.url())

      return pathname === clientGrantSavePath && response.request().method() === 'PATCH'
    },
    { timeout: 5000 },
  )
}

async function sharedConnections(app: FixtureApp, owner: Page, member: Page) {
  await app.claim(owner)
  const { origin, pathname: ownerWorkspace } = new URL(owner.url())
  await app.github.intercept(member.context())
  const studio = await createGrantStudio(owner)
  await joinGrantStudio(owner, member, app.github, friend, 'Workspace Member', origin + studio)
  await member.goto(`${origin}/workspaces`)
  await visitPersonalWorkspace(member)
  const memberWorkspace = new URL(member.url()).pathname
  app.upstream.controls.tools = providerTools
  const personal = await app.connect(
    member,
    memberWorkspace,
    'Personal Notes',
    'personal-notes-fixture',
  )
  const shared = await app.connect(owner, studio, 'Shared Notes', 'shared-notes-fixture')
  const ungranted = await app.connect(owner, studio, 'Other Shared Notes', 'other-notes-fixture')
  await app.probe(member, personal)
  await app.probe(owner, shared)
  await app.probe(owner, ungranted)

  return { personal, shared, ungranted, studio, ownerWorkspace, memberWorkspace }
}

test(`PostgreSQL Client grant edits apply from Clients and Connection Access`, async ({
  page,
  browser,
}) => {
  test.skip(!postgresBin, 'Set PATCHBAY_TEST_POSTGRES_BIN.')
  test.setTimeout(90_000)
  const database = await createPostgresDatabase()
  const installation = await createInstallation(postgresTestStorage(database.url))
  const memberContext = await browser.newContext()
  const member = await memberContext.newPage()
  try {
    const { url } = installation
    const resource = `${url}/mcp`
    const app = await personalInstallation(installation)
    try {
      const { personal, shared, studio, memberWorkspace } = await sharedConnections(
        app,
        page,
        member,
      )
      const sharedUrl = `${url}${studio}/connections/${shared.connectionId}`
      await setMemberGrant(page, sharedUrl)
      const client = await personalClient(url, 'Notes Client')
      try {
        const tokens = await delegate(member, client, resource, false, async () => {
          await selectConsentTool(member, 'Personal Notes', 'search')
          await selectConsentTool(member, 'Shared Notes', 'search')
        })
        const mcp = await connectMcp(resource, tokens.access_token)
        try {
          const search = await findTool(mcp, shared.connectionId, 'search')
          const personalSearch = await findTool(mcp, personal.connectionId, 'search')
          await expect(invoke(mcp, search)).resolves.toMatchObject({
            content: [{ type: 'text', text: 'Selected account result' }],
          })

          await openClientToolAccess(member, url, 'Notes Client')
          const sharedRow = member.getByRole('row').filter({ hasText: 'Shared Notes' })
          await expect(sharedRow).toContainText('1 of 2 tools')
          const viewport = member.viewportSize()
          if (viewport) {
            await member.setViewportSize({ width: viewport.width, height: 190 })
            const table = member.getByRole('region', {
              name: 'Client Connection Grants table',
            })
            await sharedRow.scrollIntoViewIfNeeded()
            await expect(sharedRow).toBeInViewport()
            const pageScroll = await member.evaluate(() => window.scrollY)
            const tableScroll = await table.evaluate((element) => element.scrollTop)
            expect(pageScroll).toBeGreaterThan(0)
            expect(tableScroll).toBe(0)
            await member.setViewportSize(viewport)
          }
          const clientUrl = member.url()
          await openClientGrantAction(sharedRow)
          const dialog = member.getByRole('dialog', { name: 'Edit grant for Notes Client' })
          const clientForm = dialog.getByRole('group', { name: 'Shared Notes', exact: true })
          await expect(clientForm.getByRole('checkbox', { name: 'search' })).toBeChecked()
          await clientForm.getByRole('button', { name: 'Select all current tools' }).click()
          await expect(clientForm.getByRole('checkbox', { name: 'fetch' })).toBeChecked()

          const sibling = await member.context().newPage()
          try {
            await sibling.goto(
              `${url}${memberWorkspace}/connections/${personal.connectionId}/access`,
            )
            const personalRow = sibling.getByRole('row').filter({ hasText: 'Notes Client' })
            await openClientGrantAction(personalRow)
            await sibling.getByRole('checkbox', { name: 'fetch', exact: true }).check()
            await sibling.getByRole('button', { name: 'Save grant' }).click()
            await expect(personalRow).toContainText('2 of 2 tools')
          } finally {
            await sibling.close()
          }

          await dialog.getByRole('button', { name: 'Save grant' }).click()
          await expect(sharedRow).toContainText('2 of 2 tools')
          await expect(dialog).toHaveCount(0)

          const fetch = await findTool(mcp, shared.connectionId, 'fetch')
          app.upstream.calls.length = 0
          await expect(invoke(mcp, fetch)).resolves.toMatchObject({
            content: [{ type: 'text', text: 'Selected account result' }],
          })
          expect(app.upstream.calls.filter(({ method }) => method === 'tools/call')).toMatchObject([
            { toolName: 'fetch', authorization: 'Bearer shared-notes-fixture' },
          ])

          const retained = await delegateRetained(member, client, resource, database)
          await member.goto(sharedUrl)
          await member.getByRole('link', { name: 'Access', exact: true }).click()
          const access = member.getByRole('table', { name: 'Client Connection Grants' })
          const clientRow = access.getByRole('row').filter({ hasText: 'Notes Client' })
          await expect(clientRow).toHaveCount(1)
          await expect(clientRow).toContainText('2 of 2 tools')
          await openClientGrantAction(clientRow)
          const accessForm = member.getByRole('group', { name: 'Shared Notes', exact: true })
          await expect(accessForm.getByRole('checkbox', { name: 'fetch' })).toBeChecked()
          await accessForm.getByRole('checkbox', { name: 'search' }).uncheck()
          await member.getByRole('button', { name: 'Save grant' }).click()
          await expect(clientRow).toContainText('1 of 2 tools')

          await member.goto(clientUrl)
          await expect(sharedRow).toContainText('1 of 2 tools')
          await openClientGrantAction(sharedRow)
          await expect(clientForm.getByRole('checkbox', { name: 'search' })).not.toBeChecked()
          await expect(clientForm.getByRole('checkbox', { name: 'fetch' })).toBeChecked()

          app.upstream.calls.length = 0
          await assertToolDenied(mcp, search)
          expect(app.upstream.calls).toEqual([])
          const discovered = await mcp.callTool({
            name: 'patchbay.search',
            arguments: { connectionId: shared.connectionId },
          })
          expect(discovered.structuredContent).toMatchObject({ items: [{ toolName: 'fetch' }] })
          await expect(invoke(mcp, personalSearch)).resolves.toMatchObject({
            content: [{ type: 'text', text: 'Selected account result' }],
          })
          const personalFetch = await findTool(mcp, personal.connectionId, 'fetch')
          await expect(invoke(mcp, personalFetch)).resolves.toMatchObject({
            content: [{ type: 'text', text: 'Selected account result' }],
          })

          const retainedMcp = await connectMcp(resource, retained.access_token)
          try {
            await expect(invoke(retainedMcp, search)).resolves.toMatchObject({
              content: [{ type: 'text', text: 'Selected account result' }],
            })
          } finally {
            await retainedMcp.close()
          }
        } finally {
          await mcp.close()
        }
      } finally {
        await client.close()
      }
    } finally {
      await app.close()
    }
  } finally {
    await memberContext.close()
    await installation.dispose()
    await database.dispose()
  }
})

test(`PostgreSQL Client grant edits reject stale drafts and changes outside current authority`, async ({
  page,
  browser,
}) => {
  test.skip(!postgresBin, 'Set PATCHBAY_TEST_POSTGRES_BIN.')
  test.setTimeout(90_000)
  const database = await createPostgresDatabase()
  const installation = await createInstallation(postgresTestStorage(database.url))
  const memberContext = await browser.newContext()
  const member = await memberContext.newPage()
  try {
    const { url } = installation
    const resource = `${url}/mcp`
    const app = await personalInstallation(installation)
    try {
      const { shared, studio, ownerWorkspace, memberWorkspace } = await sharedConnections(
        app,
        page,
        member,
      )
      const sharedUrl = `${url}${studio}/connections/${shared.connectionId}`
      await setMemberGrant(page, sharedUrl)
      const ownerClient = await personalClient(url, 'Owner Notes Client')
      try {
        await delegate(page, ownerClient, resource)
        await setMemberGrant(page, sharedUrl, undefined, operator.login)
        const grants = page.getByRole('table', { name: 'Client Connection Grants' })
        await expect(grants.getByText('Owner Notes Client', { exact: true })).toBeVisible()
      } finally {
        await ownerClient.close()
      }
      const client = await personalClient(url, 'Notes Client')
      try {
        const tokens = await delegate(member, client, resource, false, async () => {
          await selectConsentTool(member, 'Shared Notes', 'search')
        })
        const mcp = await connectMcp(resource, tokens.access_token)
        try {
          const search = await findTool(mcp, shared.connectionId, 'search')
          await openClientToolAccess(member, url, 'Notes Client')
          const sharedRow = member.getByRole('row').filter({ hasText: 'Shared Notes' })
          const fetch = member.getByRole('checkbox', { name: 'fetch', exact: true })
          const save = member.getByRole('button', { name: 'Save grant' })
          await openClientGrantAction(sharedRow)
          await fetch.check()

          const sibling = await member.context().newPage()
          try {
            await sibling.goto(`${sharedUrl}/access`)
            await expect(sibling.getByText('Owner Notes Client', { exact: true })).toHaveCount(0)
            const row = sibling.getByRole('row').filter({ hasText: 'Notes Client' })
            await openClientGrantAction(row)
            await sibling.getByRole('checkbox', { name: 'search', exact: true }).uncheck()
            await sibling.getByRole('button', { name: 'Save grant' }).click()
            await expect(row).toContainText('0 of 2 tools')
          } finally {
            await sibling.close()
          }

          await save.click()
          await expect(member.getByRole('alert')).toContainText('This Client grant changed')
          await expect(fetch).toBeChecked()
          await member.getByRole('button', { name: 'Discard draft and refresh access' }).click()
          await expect(sharedRow).toContainText('0 of 2 tools')
          await openClientGrantAction(sharedRow)
          await fetch.check()

          await setMemberGrant(page, sharedUrl, 'search')
          const [denied] = await Promise.all([waitForClientGrantSave(member), save.click()])
          expect(denied.status()).toBe(409)
          expect(await denied.json()).toMatchObject({
            error: { code: 'CLIENT_CONSENT_TOOLS_CHANGED' },
          })
          await expect(member.getByRole('alert')).toContainText('The available tools changed')
          const draft = member.getByRole('group', { name: 'Shared Notes', exact: true })
          await expect(fetch).toHaveCount(0)
          await expect(draft.getByRole('checkbox', { name: 'search' })).toBeVisible()
          await expect(draft).toHaveAccessibleDescription(/The available tools changed/)

          const body = denied.request().postData() ?? ''
          const memberPersonalId = memberWorkspace.split('/').at(-1) ?? ''
          const ownerPersonalId = ownerWorkspace.split('/').at(-1) ?? ''
          expect(body).toContain(memberPersonalId)
          const foreign = await page.request.patch(denied.url(), {
            headers: app.headers,
            data: body.replace(memberPersonalId, ownerPersonalId),
          })
          expect(foreign.status()).toBe(409)
          expect(await foreign.json()).toMatchObject({
            error: { code: 'CLIENT_AUTHORIZATION_UNAVAILABLE' },
          })
          await page.goto(member.url())
          await expect(page.getByRole('alert')).toContainText(
            'This Client Authorization is unavailable.',
          )

          const memberGrant = await openMemberGrant(page, sharedUrl)
          await page.getByRole('button', { name: 'Remove grant' }).click()
          await expect(memberGrant.getByText('No grant')).toBeVisible()
          await member.bringToFront()
          await member.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
          await expect(sharedRow).toHaveCount(0)
          await expect(draft).toHaveCount(0)

          // Restoring member authority must leave both rejected additions absent.
          await setMemberGrant(page, sharedUrl)
          app.upstream.calls.length = 0
          await assertToolDenied(mcp, search)
          expect((await connectionInventory(mcp)).structuredContent).toEqual({ connections: [] })
          expect(app.upstream.calls).toEqual([])
        } finally {
          await mcp.close()
        }
      } finally {
        await client.close()
      }
    } finally {
      await app.close()
    }
  } finally {
    await memberContext.close()
    await installation.dispose()
    await database.dispose()
  }
})

test(`PostgreSQL Client grant edits remove unavailable selections without restoring access`, async ({
  page,
  browser,
}) => {
  test.skip(!postgresBin, 'Set PATCHBAY_TEST_POSTGRES_BIN.')
  test.setTimeout(90_000)
  const database = await createPostgresDatabase()
  const installation = await createInstallation(postgresTestStorage(database.url))
  const member = await browser.newPage()
  try {
    const { url } = installation
    const resource = `${url}/mcp`
    const app = await personalInstallation(installation)
    try {
      const { personal, shared, ungranted, studio } = await sharedConnections(app, page, member)
      const sharedUrl = `${url}${studio}/connections/${shared.connectionId}`
      const otherUrl = `${url}${studio}/connections/${ungranted.connectionId}`
      await setMemberGrant(page, sharedUrl)
      await setMemberGrant(page, otherUrl)
      const client = await personalClient(url, 'Notes Client')
      const independent = await personalClient(url, 'Independent Client')
      try {
        const tokens = await delegate(member, client, resource, false, async () => {
          await selectConsentTool(member, 'Personal Notes', 'search')
          await selectConsentTool(member, 'Shared Notes', 'search')
          await selectConsentTool(member, 'Shared Notes', 'fetch')
          await selectConsentTool(member, 'Other Shared Notes', 'search')
        })
        const separate = await delegate(member, independent, resource, false, async () => {
          await selectConsentTool(member, 'Shared Notes', 'fetch')
          await selectConsentTool(member, 'Other Shared Notes', 'search')
        })
        const mcp = await connectMcp(resource, tokens.access_token)
        const otherMcp = await connectMcp(resource, separate.access_token)
        try {
          const fetch = await findTool(mcp, shared.connectionId, 'fetch')
          const search = await findTool(mcp, shared.connectionId, 'search')
          const otherSearch = await findTool(mcp, ungranted.connectionId, 'search')
          const personalSearch = await findTool(mcp, personal.connectionId, 'search')

          await setMemberGrant(page, sharedUrl, 'search')
          await member.goto(`${sharedUrl}/access`)
          const row = member.getByRole('row').filter({ hasText: 'Notes Client' })
          await expect(row).toContainText('1 currently unavailable')
          await openClientGrantAction(row, 'Remove unavailable selections')
          const confirmation = member.getByRole('alertdialog', {
            name: 'Remove unavailable selections?',
          })
          const clear = confirmation.getByRole('button', { name: 'Remove unavailable selections' })

          // A removal in one grant cannot target a tool saved on another Connection.
          await member.route(
            `${url}${clientGrantSavePath}`,
            async (route) => {
              const incoming = clientGrantSaveSchema.parse(route.request().postDataJSON())
              const removal = incoming.changes[fetch.toolId]
              expect(removal).toMatchObject({ selected: false })
              await route.continue({
                postData: JSON.stringify({
                  ...incoming,
                  changes: { [otherSearch.toolId]: removal },
                }),
              })
            },
            { times: 1 },
          )
          const [invalid] = await Promise.all([waitForClientGrantSave(member), clear.click()])
          expect(invalid.status()).toBe(409)
          await expect(confirmation.getByRole('alert')).toContainText('This Client grant changed')
          await confirmation.getByRole('button', { name: 'Cancel' }).click()

          await openClientGrantAction(row, 'Remove unavailable selections')
          const [saved] = await Promise.all([waitForClientGrantSave(member), clear.click()])
          expect(saved.status()).toBe(204)
          await expect(row.getByText('1 currently unavailable')).toHaveCount(0)
          const stale = await member.request.patch(saved.url(), {
            headers: app.headers,
            data: saved.request().postData() ?? '',
          })
          expect(stale.status()).toBe(409)

          const otherMemberGrant = await openMemberGrant(page, otherUrl)
          await page.getByRole('button', { name: 'Remove grant' }).click()
          await expect(otherMemberGrant.getByText('No grant')).toBeVisible()
          await openClientToolAccess(member, url, 'Notes Client')
          await expect(member.getByText('Other Shared Notes', { exact: true })).toHaveCount(0)
          const unavailable = member.getByRole('region', {
            name: 'Unavailable Connection grants',
          })
          await expect(unavailable).toContainText('1 saved tool')
          await unavailable.getByRole('button', { name: 'Remove unavailable grant' }).click()
          await member
            .getByRole('alertdialog', { name: 'Remove grant?' })
            .getByRole('button', { name: 'Remove grant', exact: true })
            .click()
          await expect(unavailable).toHaveCount(0)

          await setMemberGrant(page, sharedUrl)
          await setMemberGrant(page, otherUrl)
          app.upstream.calls.length = 0
          await assertToolDenied(mcp, fetch)
          await assertToolDenied(mcp, otherSearch)
          expect(app.upstream.calls).toEqual([])

          for (const [authorization, target] of [
            [mcp, search],
            [mcp, personalSearch],
            [otherMcp, fetch],
            [otherMcp, otherSearch],
          ] as const) {
            await expect(invoke(authorization, target)).resolves.toMatchObject({
              content: [{ type: 'text', text: 'Selected account result' }],
            })
          }
        } finally {
          await otherMcp.close()
          await mcp.close()
        }
      } finally {
        await independent.close()
        await client.close()
      }
    } finally {
      await app.close()
    }
  } finally {
    await member.context().close()
    await installation.dispose()
    await database.dispose()
  }
})

test(`PostgreSQL Client consent selects Personal and Shared tools within live member grants`, async ({
  page,
  browser,
}) => {
  test.skip(!postgresBin, 'Set PATCHBAY_TEST_POSTGRES_BIN.')
  test.setTimeout(90_000)
  const database = await createPostgresDatabase()
  const installation = await createInstallation(postgresTestStorage(database.url))
  const member = await browser.newPage()
  try {
    const { url } = installation
    const resource = `${url}/mcp`
    const app = await personalInstallation(installation)
    try {
      const { personal, shared, ungranted, studio } = await sharedConnections(app, page, member)
      const sharedUrl = `${url}${studio}/connections/${shared.connectionId}`
      await setMemberGrant(page, sharedUrl, 'search')
      const client = await personalClient(url, 'Notes Client')
      try {
        const tokens = await delegate(member, client, resource, false, async () => {
          const sharedNotes = await openConsentConnection(member, 'Shared Notes')
          const search = sharedNotes.getByRole('checkbox', { name: 'search', exact: true })
          await expect(search).toBeVisible()
          await expect(search).not.toBeChecked()
          await expect(
            sharedNotes.getByRole('checkbox', { name: 'fetch', exact: true }),
          ).toHaveCount(0)
          await expect(member.getByRole('group', { name: 'Other Shared Notes' })).toHaveCount(0)
          await sharedNotes
            .getByRole('checkbox', { name: /^Select all current tools for Shared Notes/ })
            .check()
          await expect(search).toBeChecked()
        })
        const mcp = await connectMcp(resource, tokens.access_token)
        try {
          const inventory = await connectionInventory(mcp)
          expect(inventory.structuredContent).toEqual({
            connections: [
              {
                connectionId: shared.connectionId,
                connectionName: 'Shared Notes',
                providerName: 'Shared Notes',
                workspaceName: 'Grant Studio',
              },
            ],
          })
          const target = await findTool(mcp, shared.connectionId, 'search')
          await expect(invoke(mcp, target)).resolves.toMatchObject({
            content: [{ type: 'text', text: 'Selected account result' }],
          })
          expect(app.upstream.calls.filter(({ method }) => method === 'tools/call')).toMatchObject([
            { toolName: 'search', authorization: 'Bearer shared-notes-fixture' },
          ])
        } finally {
          await mcp.close()
        }

        await member.goto(`${url}/clients`)
        const scopedClient = member.getByRole('row').filter({ hasText: 'Notes Client' })
        await expect(scopedClient.getByText('Grant Studio', { exact: true })).toBeVisible()
        await expect(scopedClient.getByText('Personal Workspace', { exact: true })).toHaveCount(0)

        await setMemberGrant(page, sharedUrl)
        const bulk = await delegate(member, client, resource, false, async () => {
          const personalNotes = member.getByRole('group', { name: 'Personal Notes', exact: true })
          const sharedNotes = await openConsentConnection(member, 'Shared Notes')
          const sharedFetch = sharedNotes.getByRole('checkbox', { name: 'fetch', exact: true })
          await selectAllCurrentTools(member)
          await expect(personalNotes.getByRole('button', { expanded: false })).toContainText(
            '2 of 2 tools',
          )
          await expect(sharedNotes.getByRole('button', { expanded: true })).toContainText(
            '2 of 2 tools',
          )
          await sharedFetch.uncheck()

          app.upstream.controls.scopedTools = {
            'Bearer shared-notes-fixture': [
              ...providerTools,
              { name: 'archive', inputSchema: { type: 'object', properties: {} } },
            ],
          }
          await app.probe(page, shared)
          await setMemberGrant(page, `${url}${studio}/connections/${ungranted.connectionId}`)
        })
        const bulkMcp = await connectMcp(resource, bulk.access_token)
        try {
          const personalTarget = await findTool(bulkMcp, personal.connectionId, 'search')
          const sharedTarget = await findTool(bulkMcp, shared.connectionId, 'search')
          const reference = await delegate(member, client, resource, false, selectAllCurrentTools)
          const referenceMcp = await connectMcp(resource, reference.access_token)
          try {
            const omitted = await findTool(referenceMcp, shared.connectionId, 'fetch')
            const newTool = await findTool(referenceMcp, shared.connectionId, 'archive')
            const newConnection = await findTool(referenceMcp, ungranted.connectionId, 'search')
            const sharedSearch = await bulkMcp.callTool({
              name: 'patchbay.search',
              arguments: { connectionId: shared.connectionId },
            })
            expect(sharedSearch.structuredContent).toMatchObject({
              items: [{ toolName: 'search' }],
            })
            app.upstream.calls.length = 0
            const inventory = await connectionInventory(bulkMcp)
            const { connections } = connectionInventoryOutputSchema.parse(
              inventory.structuredContent,
            )
            expect(connections.map(({ connectionId }) => connectionId).sort()).toEqual(
              [personal.connectionId, shared.connectionId].sort(),
            )
            for (const target of [omitted, newTool, newConnection]) {
              await assertToolDenied(bulkMcp, target)
            }
            expect(app.upstream.calls).toEqual([])

            await member.goto(client.authorization(resource).url)
            await selectConsentTool(member, 'Shared Notes', 'search')

            // Reduce the member grant after this Client's call has prepared, while
            // the invocation transport is still handshaking with the provider.
            const discoveries = () => {
              return app.upstream.calls.filter(({ method }) => method === 'server/discover').length
            }
            app.upstream.controls.holdDiscoverNumber = discoveries() + 2
            const pending = invoke(bulkMcp, sharedTarget).then(
              (value) => ({ value }),
              (error: unknown) => ({ error }),
            )
            try {
              await expect.poll(discoveries).toBe(app.upstream.controls.holdDiscoverNumber)
              const row = await openMemberGrant(page, sharedUrl)
              await page.getByRole('radio', { name: 'Selected tools', exact: true }).check()
              await page.getByRole('checkbox', { name: 'search', exact: true }).uncheck()
              await page.getByRole('checkbox', { name: 'fetch', exact: true }).check()
              await page.getByRole('button', { name: 'Save grant' }).click()
              await expect(row.getByText('Selected tools', { exact: true })).toBeVisible()
            } finally {
              delete app.upstream.controls.holdDiscoverNumber
              app.upstream.release()
            }
            await expect(pending).resolves.toMatchObject({
              error: { data: { code: 'TOOL_UNAVAILABLE' } },
            })
            expect(app.upstream.calls.filter(({ method }) => method === 'tools/call')).toEqual([])

            await member.getByRole('button', { name: 'Authorize client', exact: true }).click()
            await expect(member.getByRole('alert')).toHaveText(
              'The available tools changed. Reload this page and review your selection.',
            )
            expect(client.callbacks).toHaveLength(3)
            await member.reload()
            const available = await openConsentConnection(member, 'Shared Notes')
            await expect(available.getByRole('checkbox', { name: 'fetch' })).toBeVisible()
            await expect(
              available.getByRole('checkbox', { name: 'search', exact: true }),
            ).toHaveCount(0)

            app.upstream.calls.length = 0
            await assertToolDenied(bulkMcp, sharedTarget)
            await assertToolDenied(bulkMcp, omitted)
            const remaining = await bulkMcp.callTool({ name: 'patchbay.search', arguments: {} })
            expect(remaining.structuredContent).toMatchObject({
              items: [
                { connectionId: personal.connectionId },
                { connectionId: personal.connectionId },
              ],
            })
            expect(
              app.upstream.calls.every(({ authorization }) => {
                return authorization === 'Bearer personal-notes-fixture'
              }),
            ).toBe(true)
            await expect(invoke(bulkMcp, personalTarget)).resolves.toMatchObject({
              content: [{ type: 'text', text: 'Selected account result' }],
            })

            const row = await openMemberGrant(page, sharedUrl)
            await page.getByRole('button', { name: 'Remove grant' }).click()
            await expect(row.getByText('No grant', { exact: true })).toBeVisible()
            app.upstream.calls.length = 0
            expect((await connectionInventory(bulkMcp)).structuredContent).toMatchObject({
              connections: [{ connectionId: personal.connectionId }],
            })
            await expect(
              bulkMcp.callTool({
                name: 'patchbay.search',
                arguments: { connectionId: shared.connectionId },
              }),
            ).rejects.toMatchObject({ data: { code: 'TOOL_UNAVAILABLE' } })
            await assertToolDenied(bulkMcp, sharedTarget)
            expect(app.upstream.calls).toEqual([])
          } finally {
            await referenceMcp.close()
          }
        } finally {
          await bulkMcp.close()
        }
      } finally {
        await client.close()
      }
    } finally {
      await app.close()
    }
  } finally {
    await member.context().close()
    await installation.dispose()
    await database.dispose()
  }
})

test('PostgreSQL Client workspace limits pause and resume saved grants within current authority', async ({
  page,
  browser,
}) => {
  test.skip(!postgresBin, 'Set PATCHBAY_TEST_POSTGRES_BIN.')
  test.setTimeout(90_000)
  const database = await createPostgresDatabase()
  const installation = await createInstallation(postgresTestStorage(database.url))
  const member = await browser.newPage()
  try {
    const { url } = installation
    const resource = `${url}/mcp`
    const app = await personalInstallation(installation)
    try {
      const { personal, shared, studio, memberWorkspace } = await sharedConnections(
        app,
        page,
        member,
      )
      const sharedUrl = `${url}${studio}/connections/${shared.connectionId}`
      await setMemberGrant(page, sharedUrl)
      const client = await personalClient(url, 'Scoped Notes Client')
      try {
        const tokens = await delegate(member, client, resource, false, async () => {
          const connection = await openConsentConnection(member, 'Shared Notes')
          await connection
            .getByRole('checkbox', { name: /^Select all current tools for Shared Notes/ })
            .check()
        })
        const mcp = await connectMcp(resource, tokens.access_token)
        try {
          const sharedSearch = await findTool(mcp, shared.connectionId, 'search')
          const sharedFetch = await findTool(mcp, shared.connectionId, 'fetch')
          await openClientToolAccess(member, url, 'Scoped Notes Client')
          const clientUrl = member.url()
          const personalRow = member.getByRole('row').filter({ hasText: 'Personal Notes' })
          const sharedRow = member.getByRole('row').filter({ hasText: 'Shared Notes' })
          const limit = member.getByRole('region', { name: 'Workspace limit' })
          const editLimit = limit.getByRole('button', { name: 'Edit limit' })
          const editor = member.getByRole('dialog', { name: 'Edit workspace limit' })
          const personalChoice = editor.getByRole('checkbox', { name: 'Personal Workspace' })
          const sharedChoice = editor.getByRole('checkbox', { name: 'Grant Studio' })
          const saveLimit = editor.getByRole('button', { name: 'Save limit' })
          const picker = member.getByRole('dialog', { name: 'Add access', exact: true })

          await chooseClientConnection(member, 'Personal Workspace', 'Personal Notes')
          const toolPicker = member.getByRole('dialog', { name: /Grant tools to/ })
          await toolPicker.getByRole('button', { name: 'Back' }).click()
          await expect(picker.getByRole('combobox', { name: 'Connection' })).toContainText(
            'Personal Notes',
          )
          await picker.getByRole('button', { name: 'Choose tools' }).click()
          await toolPicker.getByRole('checkbox', { name: 'search', exact: true }).check()
          const [grant] = await Promise.all([
            waitForClientGrantSave(member),
            member.getByRole('button', { name: 'Grant 1 tool in Personal Workspace' }).click(),
          ])
          expect(grant.status()).toBe(204)
          await expect(personalRow).toContainText('1 of 2 tools')
          await expect(sharedRow).toContainText('2 of 2 tools')
          const personalSearch = await findTool(mcp, personal.connectionId, 'search')

          await editLimit.click()
          await personalChoice.uncheck()
          await expect(editor.getByRole('status')).toContainText(
            'Saving disables 1 Connection grant',
          )
          await saveLimit.click()
          await expect(editor).toHaveCount(0)
          await expect(limit.getByText('Grant Studio')).toBeVisible()
          await expect(limit.getByText('Personal Workspace')).toHaveCount(0)
          await expect(personalRow).toContainText('1 saved tool')
          await expect(personalRow).toContainText('Not allowed')
          await member.getByRole('button', { name: 'Add access', exact: true }).click()
          await expect(picker.getByText('There are no additional Connections')).toBeVisible()
          await member.keyboard.press('Escape')
          await expect(picker).toHaveCount(0)

          app.upstream.calls.length = 0
          await assertToolDenied(mcp, personalSearch)
          expect(app.upstream.calls).toEqual([])
          expect((await connectionInventory(mcp)).structuredContent).toMatchObject({
            connections: [{ connectionId: shared.connectionId }],
          })
          await expect(invoke(mcp, sharedSearch)).resolves.toMatchObject({
            content: [{ type: 'text', text: 'Selected account result' }],
          })

          const personalAccess = `${url}${memberWorkspace}/connections/${personal.connectionId}/access`
          await member.goto(personalAccess)
          await expect(
            member.getByText('None of your Clients has editable tool access.'),
          ).toBeVisible()
          await member.goto(clientUrl)
          await editLimit.click()
          await personalChoice.check()
          await expect(editor.getByRole('status')).toContainText(
            'Saving makes 1 saved grant eligible again',
          )
          await saveLimit.click()
          await expect(limit.getByText('Personal Workspace')).toBeVisible()
          await expect(personalRow).toContainText('1 of 2 tools')
          await expect(invoke(mcp, personalSearch)).resolves.toMatchObject({
            content: [{ type: 'text', text: 'Selected account result' }],
          })

          await openClientGrantAction(personalRow)
          const editGrant = member.getByRole('dialog', {
            name: 'Edit grant for Scoped Notes Client',
          })
          await editGrant.getByRole('checkbox', { name: 'search', exact: true }).uncheck()
          await editGrant.getByRole('button', { name: 'Save grant' }).click()
          await expect(personalRow).toContainText('0 of 2 tools')
          await assertToolDenied(mcp, personalSearch)
          expect((await connectionInventory(mcp)).structuredContent).toMatchObject({
            connections: [{ connectionId: shared.connectionId }],
          })
          await member.goto(`${url}/clients`)
          const listed = member.getByRole('row').filter({ hasText: 'Scoped Notes Client' })
          await expect(listed.getByText('Grant Studio', { exact: true })).toBeVisible()
          await expect(listed.getByText('Personal Workspace', { exact: true })).toHaveCount(0)
          await member.goto(clientUrl)
          await expect(personalRow).toContainText('0 of 2 tools')
          await openClientGrantAction(personalRow)
          await expect(
            editGrant.getByRole('checkbox', { name: 'search', exact: true }),
          ).not.toBeChecked()
          await editGrant.getByRole('button', { name: 'Cancel' }).click()
          await openClientGrantAction(personalRow, 'Remove grant')
          await member
            .getByRole('alertdialog', { name: 'Remove grant?' })
            .getByRole('button', { name: 'Remove grant', exact: true })
            .click()
          await expect(personalRow).toHaveCount(0)
          await chooseClientConnection(member, 'Personal Workspace', 'Personal Notes')
          await toolPicker.getByRole('checkbox', { name: 'search', exact: true }).check()
          await toolPicker
            .getByRole('button', { name: 'Grant 1 tool in Personal Workspace' })
            .click()
          await expect(personalRow).toContainText('1 of 2 tools')

          await editLimit.click()
          await sharedChoice.uncheck()
          await saveLimit.click()
          await expect(sharedRow).toContainText('2 saved tools')
          await assertToolDenied(mcp, sharedSearch)
          await setMemberGrant(page, sharedUrl, 'search')
          await editLimit.click()
          await sharedChoice.check()
          await saveLimit.click()
          await expect(sharedRow).toContainText('1 currently unavailable')
          await expect(invoke(mcp, sharedSearch)).resolves.toMatchObject({
            content: [{ type: 'text', text: 'Selected account result' }],
          })
          await assertToolDenied(mcp, sharedFetch)

          await editLimit.click()
          await personalChoice.uncheck()
          await saveLimit.click()
          await expect(limit.getByText('Personal Workspace')).toHaveCount(0)
          await personalRow
            .getByRole('button', { name: 'Grant actions for Personal Notes' })
            .click()
          await expect(member.getByRole('menuitem', { name: 'Edit grant' })).toBeDisabled()
          const remove = member.getByRole('menuitem', { name: 'Remove grant', exact: true })
          await expect(remove).toBeVisible()
          const labelFits = await remove.evaluate((item) => {
            const label = [...item.childNodes].find(
              (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
            )
            if (!label) {
              return false
            }
            const range = document.createRange()
            range.selectNodeContents(label)
            const bounds = range.getBoundingClientRect()

            return (
              range.getClientRects().length === 1 &&
              bounds.right <= item.getBoundingClientRect().right
            )
          })
          expect(labelFits).toBe(true)
          await remove.click()
          const removal = member.getByRole('alertdialog', { name: 'Remove grant?' })
          await expect(removal).toHaveAccessibleDescription(/Personal Notes.*Scoped Notes Client/)
          const cancel = removal.getByRole('button', { name: 'Cancel' })
          await expect(cancel).toBeFocused()
          await cancel.click()
          await expect(personalRow).toContainText('1 saved tool')
          await openClientGrantAction(personalRow, 'Remove grant')
          await removal.getByRole('button', { name: 'Remove grant', exact: true }).click()
          await expect(personalRow).toHaveCount(0)
          const denied = await member.request.patch(grant.url(), {
            headers: app.headers,
            data: grant.request().postData() ?? '',
          })
          expect(denied.status()).toBe(409)
          expect(await denied.json()).toMatchObject({
            error: { code: 'CLIENT_CONSENT_TOOLS_CHANGED' },
          })
          await editLimit.click()
          await personalChoice.check()
          await saveLimit.click()
          await expect(limit.getByText('Personal Workspace')).toBeVisible()
          await expect(personalRow).toHaveCount(0)
          await assertToolDenied(mcp, personalSearch)

          await openClientGrantAction(sharedRow, 'Remove grant')
          await removal.getByRole('button', { name: 'Remove grant', exact: true }).click()
          await expect(sharedRow).toHaveCount(0)
          await setMemberGrant(page, sharedUrl)
          await assertToolDenied(mcp, sharedSearch)
          await assertToolDenied(mcp, sharedFetch)
        } finally {
          await mcp.close()
        }
      } finally {
        await client.close()
      }
    } finally {
      await app.close()
    }
  } finally {
    await member.close()
    await installation.dispose()
    await database.dispose()
  }
})
