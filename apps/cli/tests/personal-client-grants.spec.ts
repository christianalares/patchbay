import { join } from 'node:path'
import type { Client } from '@modelcontextprotocol/client'
import {
  builtInPatchbayConnection,
  clientGrantSavePath,
  consumerInteractionSchema,
} from '@patchbay/contracts'
import Database from 'better-sqlite3'
import { z } from 'zod'
import { openClientAction } from './client-controls.js'
import { initialize } from './consumer-installation.js'
import { createInstallation, expect, test } from './installation.js'
import {
  assertToolDenied,
  connectMcp,
  createGrantStudio,
  delegate,
  exchangeDelegation,
  findTool,
  openConsentConnection,
  personalClient,
  personalInstallation,
  selectConsentTool,
} from './personal-mcp-fixture.js'
import { createPostgresDatabase, postgresBin } from './postgres-installation.js'

const providerTools = [
  { name: 'search', inputSchema: { type: 'object', properties: {} } },
  { name: 'fetch', inputSchema: { type: 'object', properties: {} } },
]
const updatedProviderTools = [
  { name: 'search', inputSchema: { type: 'object', properties: {} } },
  {
    name: 'fetch',
    description: 'Fetch an individual note',
    inputSchema: { type: 'object', properties: {} },
  },
]

async function assertInventory(mcp: Client, connections: unknown[]) {
  const inventory = { connections }
  const searched = await mcp.callTool({
    name: 'patchbay.search',
    arguments: { kind: 'connections' },
  })
  expect(searched.structuredContent).toEqual(inventory)
  const tool = await findTool(mcp, builtInPatchbayConnection.id, 'connections.list')
  const builtIn = await mcp.callTool({
    name: 'patchbay.call',
    arguments: { ...tool, arguments: {} },
  })
  expect(builtIn.structuredContent).toEqual(inventory)
}

async function assertSearch(mcp: Client, ...tools: string[]) {
  const result = await mcp.callTool({ name: 'patchbay.search', arguments: {} })
  expect(result.structuredContent).toMatchObject({
    items: tools.map((toolName) => ({ toolName })),
  })
}

for (const backend of ['SQLite', 'PostgreSQL']) {
  test(`${backend} Client consent keeps explicit Personal tool grants per authorization`, async ({
    page,
  }) => {
    test.skip(
      backend === 'PostgreSQL' && !postgresBin,
      'Set PATCHBAY_TEST_POSTGRES_BIN to the PostgreSQL bin directory.',
    )
    test.setTimeout(90_000)
    const database = backend === 'PostgreSQL' ? await createPostgresDatabase() : undefined
    const installation = await createInstallation(
      database ? { PATCHBAY_DATABASE_URL: database.url } : {},
    )
    try {
      const { url } = installation
      const resource = `${url}/mcp`
      const app = await personalInstallation(installation)
      try {
        await app.claim(page)
        app.upstream.controls.tools = providerTools
        const personal = new URL(page.url()).pathname
        const connection = await app.connect(
          page,
          personal,
          'Personal Notes',
          'personal-notes-fixture',
        )
        const ignored = await app.connect(page, personal, 'Other Notes', 'other-notes-fixture')
        const studio = await createGrantStudio(page)
        const shared = await app.connect(page, studio, 'Shared Notes', 'shared-notes-fixture')
        for (const entry of [connection, ignored, shared]) {
          await app.probe(page, entry)
        }

        const clientName = 'Notes MCP'
        const client = await personalClient(url, clientName)
        try {
          const choose = (toolName?: 'search' | 'fetch') => {
            return async () => {
              const personalNotes = await openConsentConnection(page, 'Personal Notes')
              const otherNotes = page.getByRole('group', { name: 'Other Notes', exact: true })
              const search = personalNotes.getByRole('checkbox', { name: 'search', exact: true })
              const fetch = personalNotes.getByRole('checkbox', { name: 'fetch', exact: true })
              await expect(search).toBeVisible()
              await expect(search).not.toBeChecked()
              await expect(fetch).not.toBeChecked()
              await expect(otherNotes.getByRole('button', { expanded: false })).toContainText(
                '0 of 2 tools',
              )
              await expect(page.getByRole('group', { name: 'Shared Notes' })).toHaveCount(0)
              if (toolName) {
                await (toolName === 'search' ? search : fetch).check()
                await expect(
                  personalNotes.getByRole('checkbox', {
                    name: /^Select all current tools for Personal Notes/,
                  }),
                ).toHaveAttribute('aria-checked', 'mixed')
              }
            }
          }
          const rename = async (label: string) => {
            await page.goto(`${url}/clients`)
            await openClientAction(page, clientName, 'Edit')
            const editor = page.getByRole('region', { name: 'Client tool access' })
            const name = editor.getByRole('textbox', { name: 'Client name' })
            const save = editor.getByRole('button', { name: 'Save name', exact: true })
            const breadcrumb = page.getByRole('navigation', { name: 'breadcrumb', exact: true })
            await expect(breadcrumb.getByRole('link', { name: 'Clients' })).toHaveAttribute(
              'href',
              '/clients',
            )
            await expect(name).toBeVisible()
            const inputBox = await name.boundingBox()
            const saveBox = await save.boundingBox()
            expect(saveBox).toMatchObject({ y: inputBox?.y, height: inputBox?.height })
            await name.fill(label)
            await save.click()
            await expect(editor.getByRole('heading', { name: label, exact: true })).toBeVisible()
            await expect(breadcrumb.locator('[aria-current="page"]')).toHaveText(label)
          }
          const empty = await delegate(page, client, resource, false, choose())
          await rename('Empty authorization')
          const first = await delegate(page, client, resource, false, choose('search'))
          await rename('Search authorization')
          const second = await delegate(page, client, resource, false, async () => {
            await choose('fetch')()
            app.upstream.controls.tools = updatedProviderTools
            await app.probe(page, connection)
            await page.getByRole('button', { name: 'Authorize client', exact: true }).click()
            await expect(page.getByRole('alert')).toHaveText(
              'The available tools changed. Reload this page and review your selection.',
            )
            const selection = page.getByRole('group', { name: 'Tool selection', exact: true })
            await expect(selection).toHaveAttribute('aria-invalid', 'true')
            await expect(selection).toHaveAccessibleDescription(
              'The available tools changed. Reload this page and review your selection.',
            )
            expect(client.callbacks).toHaveLength(2)
            await page.reload()
            await choose('fetch')()
          })
          const emptyMcp = await connectMcp(resource, empty.access_token)
          const searchMcp = await connectMcp(resource, first.access_token)
          const fetchMcp = await connectMcp(resource, second.access_token)
          try {
            app.upstream.calls.length = 0
            await assertInventory(emptyMcp, [])
            await assertSearch(emptyMcp)
            expect(app.upstream.calls).toEqual([])

            const inventory = [
              {
                connectionId: connection.connectionId,
                connectionName: 'Personal Notes',
                providerName: 'Personal Notes',
                workspaceName: 'Personal Workspace',
              },
            ]
            for (const scoped of [searchMcp, fetchMcp]) {
              await assertInventory(scoped, inventory)
            }
            await assertSearch(searchMcp, 'search')
            await assertSearch(fetchMcp, 'fetch')
            const search = await findTool(searchMcp, connection.connectionId, 'search')
            const fetch = await findTool(fetchMcp, connection.connectionId, 'fetch')
            app.upstream.calls.length = 0
            await assertToolDenied(emptyMcp, search)
            await assertToolDenied(searchMcp, fetch)
            await assertToolDenied(fetchMcp, search)
            for (const { connectionId } of [ignored, shared]) {
              await expect(
                searchMcp.callTool({ name: 'patchbay.search', arguments: { connectionId } }),
              ).rejects.toMatchObject({ data: { code: 'TOOL_UNAVAILABLE' } })
            }
            expect(app.upstream.calls).toEqual([])

            const call = (mcp: Client, target: typeof search) => {
              return mcp.callTool({
                name: 'patchbay.call',
                arguments: { ...target, arguments: {} },
              })
            }
            await expect(call(searchMcp, search)).resolves.toMatchObject({
              content: [{ type: 'text', text: 'Selected account result' }],
            })
            await expect(call(fetchMcp, fetch)).resolves.toMatchObject({
              content: [{ type: 'text', text: 'Selected account result' }],
            })
            expect(
              app.upstream.calls.filter(({ method }) => method === 'tools/call'),
            ).toMatchObject([
              { toolName: 'search', authorization: 'Bearer personal-notes-fixture' },
              { toolName: 'fetch', authorization: 'Bearer personal-notes-fixture' },
            ])

            app.upstream.controls.tools = [
              ...updatedProviderTools,
              { name: 'archive', inputSchema: { type: 'object', properties: {} } },
            ]
            await assertSearch(searchMcp, 'search')
            await assertSearch(fetchMcp, 'fetch')

            await page.goto(`${url}/clients`)
            const filter = page.getByRole('combobox', { name: 'Filter by workspace' })
            await filter.click()
            await page.getByRole('option', { name: 'Personal Workspace', exact: true }).click()
            await expect(
              page.getByRole('row').filter({ hasText: 'Search authorization' }),
            ).toBeVisible()
            await expect(
              page.getByRole('row').filter({ hasText: 'Empty authorization' }),
            ).toHaveCount(0)
            await filter.click()
            await page.getByRole('option', { name: 'All workspaces', exact: true }).click()
            await openClientAction(page, 'Search authorization', 'Revoke')
            await page.getByRole('button', { name: 'Confirm revocation' }).click()
            const revoked = page.getByRole('row').filter({ hasText: 'Search authorization' })
            await expect(revoked.getByText('Revoked', { exact: true })).toBeVisible()
            app.upstream.calls.length = 0
            const revokedAccess = await initialize(resource, first.access_token)
            expect(revokedAccess.status).toBe(401)
            const revokedRefresh = await client.refresh(first.refresh_token, resource)
            expect(revokedRefresh.status).toBe(400)
            expect(app.upstream.calls).toEqual([])

            await app.restart()
            const refresh = await client.refresh(second.refresh_token, resource)
            expect(refresh.status, await refresh.clone().text()).toBe(200)
            const rawTokens: unknown = await refresh.json()
            const { access_token } = z.object({ access_token: z.string() }).parse(rawTokens)
            const refreshedMcp = await connectMcp(resource, access_token)
            try {
              await assertSearch(refreshedMcp, 'fetch')
              await expect(call(refreshedMcp, fetch)).resolves.toMatchObject({
                content: [{ type: 'text', text: 'Selected account result' }],
              })
              expect(
                app.upstream.calls.filter(({ method }) => method === 'tools/call'),
              ).toMatchObject([
                { toolName: 'fetch', authorization: 'Bearer personal-notes-fixture' },
              ])
              app.upstream.controls.tools = providerTools.filter(({ name }) => name !== 'fetch')
              await app.probe(page, connection)
              app.upstream.calls.length = 0
              await assertInventory(refreshedMcp, inventory)
              await assertSearch(refreshedMcp)
              await assertToolDenied(refreshedMcp, fetch)
              expect(app.upstream.calls).toEqual([])
            } finally {
              await refreshedMcp.close()
            }
          } finally {
            await Promise.all([emptyMcp.close(), searchMcp.close(), fetchMcp.close()])
          }
        } finally {
          await client.close()
        }
      } finally {
        await app.close()
      }
    } finally {
      await installation.dispose()
      await database?.dispose()
    }
  })
}

for (const backend of ['SQLite', 'PostgreSQL']) {
  test(`${backend} Client consent approves two complete 2,000-tool Connections`, async ({
    page,
  }) => {
    test.skip(
      backend === 'PostgreSQL' && !postgresBin,
      'Set PATCHBAY_TEST_POSTGRES_BIN to the PostgreSQL bin directory.',
    )
    test.setTimeout(150_000)
    const database = backend === 'PostgreSQL' ? await createPostgresDatabase() : undefined
    const installation = await createInstallation(
      database ? { PATCHBAY_DATABASE_URL: database.url } : {},
    )
    try {
      const { url } = installation
      const resource = `${url}/mcp`
      const app = await personalInstallation(installation)
      try {
        await app.claim(page)
        app.upstream.controls.tools = Array.from({ length: 2000 }, (_, index) => {
          return {
            name: `read-note-${index}`,
            inputSchema: { type: 'object', properties: {} },
          }
        })
        const workspace = new URL(page.url()).pathname
        const first = await app.connect(page, workspace, 'Notes archive', 'archive-fixture')
        const second = await app.connect(page, workspace, 'Current notes', 'current-fixture')
        await app.probe(page, first)
        await app.probe(page, second)
        const client = await personalClient(url)
        try {
          const authorization = client.authorization(resource)
          await page.goto(authorization.url)
          await expect(page.getByRole('button', { name: 'Authorize client' })).toBeVisible()
          const serialized = await page.locator('#consumer-data').textContent()
          const interaction = consumerInteractionSchema.parse(JSON.parse(serialized ?? ''))
          if (interaction.stage !== 'personal-consent') {
            throw new Error('Expected Personal Workspace consent.')
          }

          expect(interaction.connections.map(({ tools }) => tools.length)).toEqual([2000, 2000])
          const selectAll = page.getByRole('button', { name: 'Select all current tools' })
          const approve = page.getByRole('button', { name: 'Authorize client', exact: true })
          const viewport = page.viewportSize()

          await page.setViewportSize({ width: 320, height: 568 })
          await expect(approve).toBeInViewport({ ratio: 1 })
          const archive = await openConsentConnection(page, 'Notes archive')
          const searchTools = archive.getByRole('searchbox')
          await searchTools.scrollIntoViewIfNeeded()
          await searchTools.fill('read-note-1999')
          await expect(searchTools).toBeInViewport({ ratio: 0.95 })
          await expect(approve).toBeInViewport({ ratio: 1 })
          const summary = page.getByRole('status')
          await expect(summary).toBeInViewport({ ratio: 1 })
          const summaryIsUncovered = await summary.evaluate((element) => {
            const { x, y, width, height } = element.getBoundingClientRect()
            return document.elementFromPoint(x + width / 2, y + height / 2) === element
          })
          expect(summaryIsUncovered).toBe(true)

          await archive.getByRole('button', { expanded: true }).click()
          if (viewport) {
            await page.setViewportSize(viewport)
          }

          await selectAll.click()
          await expect(page.getByRole('status')).toHaveText(
            '4000 tools selected across 2 Connections',
          )
          const approvalUrl = `${page.url()}/approve`
          const [approval] = await Promise.all([page.waitForRequest(approvalUrl), approve.click()])
          expect(Buffer.byteLength(approval.postData() ?? '')).toBeGreaterThan(128 * 1024)
          const tokens = await exchangeDelegation(page, client, authorization)
          const mcp = await connectMcp(resource, tokens.access_token)
          try {
            const removed = await findTool(mcp, first.connectionId, 'read-note-0')
            const retained = await findTool(mcp, second.connectionId, 'read-note-1999')
            expect(removed.connectionId).toBe(first.connectionId)
            expect(retained.connectionId).toBe(second.connectionId)
            await page.goto(`${url}${workspace}/connections/${first.connectionId}/access`)
            const grant = page.getByRole('table', { name: 'Client Connection Grants' })
            await grant.getByRole('button', { name: 'Edit grant' }).click()
            const draft = page.getByRole('group', { name: 'Notes archive', exact: true })
            const search = draft.getByRole('searchbox')
            await search.fill('read note 1999')
            await expect(draft.getByRole('checkbox', { name: 'read-note-1999' })).toBeChecked()
            await search.press('Enter')
            await expect(draft.getByRole('status')).toHaveText('2000 of 2000 tools selected')
            await search.clear()
            const more = draft.getByRole('button', { name: 'Show more tools' })
            for (let pageIndex = 0; pageIndex < 5; pageIndex++) {
              await more.click()
            }
            const checked = draft.getByRole('checkbox', { checked: true })
            await expect(checked).toHaveCount(300)
            await checked.evaluateAll((elements) => {
              for (const element of elements.slice(0, 300)) {
                if (element instanceof HTMLElement) {
                  element.click()
                }
              }
            })
            await expect(draft.getByRole('status')).toHaveText('1700 of 2000 tools selected')
            const [saved] = await Promise.all([
              page.waitForResponse(`${url}${clientGrantSavePath}`, { timeout: 5000 }),
              page.getByRole('button', { name: 'Save grant' }).click(),
            ])
            expect(Buffer.byteLength(saved.request().postData() ?? '')).toBeGreaterThan(16_384)
            expect(saved.status()).toBe(204)
            await expect(grant.getByText('1700 of 2000 tools')).toBeVisible()
            app.upstream.calls.length = 0
            await assertToolDenied(mcp, removed)
            expect(app.upstream.calls).toEqual([])
          } finally {
            await mcp.close()
          }

          app.upstream.controls.scopedTools = {
            'Bearer overflow-fixture': app.upstream.controls.tools.slice(0, 97),
          }
          const overflow = await app.connect(page, workspace, 'Extra notes', 'overflow-fixture')
          await app.probe(page, overflow)
          const oversized = client.authorization(resource)
          await page.goto(oversized.url)
          await selectAll.click()
          await expect(page.getByRole('status')).toHaveText(
            '4097 tools selected across 3 Connections',
          )
          await approve.click()
          await expect(page.getByRole('alert')).toHaveText('Select up to 4,096 tools.')
          expect(client.callbacks).toHaveLength(1)

          const extra = await openConsentConnection(page, 'Extra notes')
          await extra.getByRole('searchbox').fill('read-note-96')
          await extra.getByRole('checkbox', { name: 'read-note-96', exact: true }).uncheck()
          await extra.getByRole('button', { expanded: true }).click()
          await expect(page.getByRole('status')).toHaveText(
            '4096 tools selected across 3 Connections',
          )
          await openConsentConnection(page, 'Extra notes')
          await expect(extra.getByRole('searchbox')).toHaveValue('read-note-96')
          await expect(
            extra.getByRole('checkbox', { name: 'read-note-96', exact: true }),
          ).not.toBeChecked()
          await approve.click()
          const narrowed = await exchangeDelegation(page, client, oversized)
          const narrowedMcp = await connectMcp(resource, narrowed.access_token)
          try {
            const found = await narrowedMcp.callTool({
              name: 'patchbay.search',
              arguments: { connectionId: overflow.connectionId, query: 'read-note-9' },
            })
            expect(found.structuredContent).toMatchObject({
              items: expect.arrayContaining([
                expect.objectContaining({ toolName: 'read-note-95' }),
              ]),
            })
            expect(found.structuredContent).not.toMatchObject({
              items: expect.arrayContaining([
                expect.objectContaining({ toolName: 'read-note-96' }),
              ]),
            })
          } finally {
            await narrowedMcp.close()
          }
        } finally {
          await client.close()
        }
      } finally {
        await app.close()
      }
    } finally {
      await installation.dispose()
      await database?.dispose()
    }
  })
}

test('SQLite Client consent hides Connections with rejected credential scopes', async ({
  installation,
  page,
}) => {
  test.setTimeout(60_000)
  const { url } = installation
  const resource = `${url}/mcp`
  const app = await personalInstallation(installation)
  try {
    await app.claim(page)
    app.upstream.controls.scopedTools = {
      'Bearer primary-scope-fixture': providerTools.filter(({ name }) => name === 'search'),
      'Bearer secondary-scope-fixture': providerTools.filter(({ name }) => name === 'fetch'),
    }
    const personal = new URL(page.url()).pathname
    const studio = await createGrantStudio(page)
    const scoped = await app.connect(page, studio, 'Scoped notes', 'primary-scope-fixture')
    const scope = await page.request.post(`${scoped.url}/scopes`, {
      headers: app.headers,
      data: {
        revision: scoped.revision,
        label: 'Secondary',
        sourceIdentity: 'Notes resource',
        confirmSameSource: true,
        credential: { type: 'bearer', secret: 'secondary-scope-fixture' },
      },
    })
    expect(scope.ok(), await scope.text()).toBe(true)
    // The current scope editor is Shared-only. Stage a retained Personal Connection
    // with an authentic secondary credential before exercising its public consent flow.
    await app.restart(() => {
      const database = new Database(join(installation.dataDir, 'patchbay.sqlite'), {
        fileMustExist: true,
      })
      try {
        const { changes } = database
          .prepare(
            "UPDATE connection SET workspace_id = ?, shortcut_name = 'pbc-personal-scoped-notes' WHERE id = ?",
          )
          .run(personal.split('/').at(-1), scoped.connectionId)
        expect(changes).toBe(1)
      } finally {
        database.close()
      }
    })
    const notes = {
      connectionId: scoped.connectionId,
      url: `${url}/api${personal}/connections/${scoped.connectionId}`,
    }
    await app.probe(page, notes)
    const client = await personalClient(url)
    try {
      const tokens = await delegate(page, client, resource, false, () => {
        return selectConsentTool(page, 'Scoped notes', 'fetch')
      })
      const mcp = await connectMcp(resource, tokens.access_token)
      try {
        const fetch = await findTool(mcp, notes.connectionId, 'fetch')
        await page.goto(client.authorization(resource).url)
        await selectConsentTool(page, 'Scoped notes', 'search')

        app.upstream.controls.heldAuthRejection = {
          authorization: 'Bearer secondary-scope-fixture',
          method: 'tools/call',
          status: 401,
        }
        const call = mcp.callTool({ name: 'patchbay.call', arguments: { ...fetch, arguments: {} } })
        await Promise.all([
          expect(call).rejects.toMatchObject({ data: { code: 'CONNECTION_REAUTH_REQUIRED' } }),
          (async () => {
            await expect
              .poll(() => app.upstream.calls.at(-1))
              .toMatchObject({
                method: 'tools/call',
                authorization: 'Bearer secondary-scope-fixture',
              })
            app.upstream.release()
          })(),
        ])
        const state = await page.request.get(notes.url)
        const connection: unknown = await state.json()
        expect(connection).toMatchObject({
          credential: { status: 'ready' },
          credentialScopes: [{ label: 'Secondary', credentialStatus: 'reauth-required' }],
        })

        await page.getByRole('button', { name: 'Authorize client', exact: true }).click()
        await expect(page.getByRole('alert')).toHaveText(
          'The available tools changed. Reload this page and review your selection.',
        )
        expect(client.callbacks).toHaveLength(1)
        await page.reload()
        await expect(page.getByText('No Workspace tools are available to select.')).toBeVisible()
        await expect(page.getByRole('group', { name: 'Scoped notes' })).toHaveCount(0)
      } finally {
        await mcp.close()
      }
    } finally {
      await client.close()
    }
  } finally {
    await app.close()
  }
})
