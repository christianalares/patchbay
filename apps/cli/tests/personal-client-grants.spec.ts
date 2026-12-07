import type { Client } from '@modelcontextprotocol/client'
import { builtInPatchbayConnection } from '@patchbay/contracts'
import { z } from 'zod'
import { openClientAction, openClientEditor } from './client-controls.js'
import { initialize } from './consumer-installation.js'
import { createInstallation, expect, test } from './installation.js'
import {
  assertToolDenied,
  connectMcp,
  createGrantStudio,
  delegate,
  findTool,
  personalClient,
  personalInstallation,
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
              const personalNotes = page.getByRole('group', { name: 'Personal Notes', exact: true })
              const otherNotes = page.getByRole('group', { name: 'Other Notes', exact: true })
              const search = personalNotes.getByRole('checkbox', { name: 'search', exact: true })
              const fetch = personalNotes.getByRole('checkbox', { name: 'fetch', exact: true })
              await expect(search).toBeVisible()
              await expect(search).not.toBeChecked()
              await expect(fetch).not.toBeChecked()
              await expect(otherNotes.getByRole('checkbox')).toHaveCount(2)
              await expect(page.getByRole('group', { name: 'Shared Notes' })).toHaveCount(0)
              if (toolName) {
                await (toolName === 'search' ? search : fetch).check()
              }
            }
          }
          const rename = async (label: string) => {
            await page.goto(`${url}/clients`)
            const editor = await openClientEditor(page, clientName)
            await editor.getByRole('textbox', { name: 'Client name' }).fill(label)
            await editor.getByRole('button', { name: 'Save name', exact: true }).click()
            await expect(editor).toHaveCount(0)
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

test('Client consent saves a large explicit Personal tool selection', async ({
  installation,
  page,
}) => {
  test.setTimeout(60_000)
  const { url } = installation
  const resource = `${url}/mcp`
  const app = await personalInstallation(installation)

  try {
    await app.claim(page)
    app.upstream.controls.tools = Array.from({ length: 450 }, (_, index) => {
      return {
        name: `read-note-${String(index).padStart(3, '0')}`,
        inputSchema: { type: 'object', properties: {} },
      }
    })
    const notes = await app.connect(
      page,
      new URL(page.url()).pathname,
      'Notes archive',
      'archive-fixture',
    )
    await app.probe(page, notes)
    const client = await personalClient(url)
    try {
      const approval = page.waitForRequest((request) => request.url().endsWith('/approve'))
      const tokens = await delegate(page, client, resource, false, async () => {
        const group = page.getByRole('group', { name: 'Notes archive', exact: true })
        const tools = group.getByRole('checkbox')
        await expect(tools).toHaveCount(450)
        await tools.evaluateAll((elements) => {
          // Leave one tool unchecked while submitting a selection above the ordinary OAuth limit.
          for (const element of elements.slice(1)) {
            if (element instanceof HTMLElement) {
              element.click()
            }
          }
        })
        await expect(group.getByRole('checkbox', { checked: true })).toHaveCount(449)
      })
      const request = await approval
      expect(Buffer.byteLength(request.postData() ?? '')).toBeGreaterThan(16_384)

      const mcp = await connectMcp(resource, tokens.access_token)
      try {
        const search = (query: string) =>
          mcp.callTool({ name: 'patchbay.search', arguments: { query } })
        const selected = await search('read-note-449')
        expect(selected.structuredContent).toMatchObject({ items: [{ toolName: 'read-note-449' }] })
        const excluded = await search('read-note-000')
        expect(excluded.structuredContent).toMatchObject({ items: [] })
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
