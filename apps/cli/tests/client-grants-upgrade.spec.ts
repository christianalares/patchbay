import { randomBytes } from 'node:crypto'
import { access } from 'node:fs/promises'
import { join } from 'node:path'
import { connectionInventoryOutputSchema, restoreReportSchema } from '@patchbay/contracts'
import type { Page } from '@playwright/test'
import { openClientAction, openClientEditor } from './client-controls.js'
import { controlledClient } from './consumer-client.js'
import { consumerInstallation } from './consumer-installation.js'
import { friend } from './github-fixture.js'
import { createInstallation, expect, test } from './installation.js'
import {
  assertToolDenied,
  connectMcp,
  createGrantStudio,
  delegate,
  findTool,
  joinGrantStudio,
  openConsentConnection,
  personalClient,
  personalInstallation,
  selectConsentTool,
  workspaceConnectionSettings,
} from './personal-mcp-fixture.js'
import { createPostgresDatabase, postgresBin } from './postgres-installation.js'
import { transformArtifact } from './restore-artifact.js'
import { restoreBackupSecret } from './restore-fixture.js'
import { upstreamFixture } from './upstream.js'
import { visitPersonalWorkspace } from './workspace-navigation.js'

const launcher = process.env.PATCHBAY_PRE_CLIENT_GRANTS_LAUNCHER
const scopedLauncher = process.env.PATCHBAY_PRE_CLIENT_GRANT_CUTOVER_LAUNCHER
const searchTool = { name: 'search', inputSchema: { type: 'object', properties: {} } }
const fetchTool = { name: 'fetch', inputSchema: { type: 'object', properties: {} } }
const departing = { id: 567, login: 'departing', email: 'departing@example.test' }

for (const { backend, large } of [
  { backend: 'SQLite', large: false },
  { backend: 'PostgreSQL', large: false },
  { backend: 'SQLite', large: true },
  { backend: 'PostgreSQL', large: true },
] as const) {
  test(`${backend} stopped restore preserves ${large ? 'a 4,096-tool scoped backup' : 'a pre-grant backup'} under fresh authority`, async ({
    page,
    browser,
  }) => {
    test.skip(
      !large && !launcher,
      'Set PATCHBAY_PRE_CLIENT_GRANTS_LAUNCHER to the retained release.',
    )
    test.skip(backend === 'PostgreSQL' && !postgresBin, 'Set PATCHBAY_TEST_POSTGRES_BIN.')
    test.setTimeout(150_000)
    const sourceLauncher = large ? scopedLauncher : launcher
    const database = backend === 'PostgreSQL' ? await createPostgresDatabase() : undefined
    const installation = await createInstallation(
      database ? { PATCHBAY_DATABASE_URL: database.url } : {},
    )
    const cleanup: Array<() => Promise<unknown>> = []

    try {
      const { directory, url } = installation
      const resource = `${url}/mcp`
      const app = await personalInstallation(installation, {
        ...(sourceLauncher && { launcher: sourceLauncher }),
      })
      cleanup.push(app.close)
      await app.claim(page)
      const personal = new URL(page.url()).pathname
      let connectionName = 'Legacy notes'
      let chosenTool = 'search'
      let omittedTool = 'fetch'
      if (large) {
        await observeCapacity(app, page, personal, 97)
        connectionName = 'Overflow notes'
        chosenTool = 'read-note-95'
        omittedTool = 'read-note-94'
      } else {
        app.upstream.controls.tools = [searchTool, fetchTool]
        const saved = await app.connect(page, personal, connectionName, 'legacy-credential')
        await app.probe(page, saved)
      }

      const archived = await personalClient(url, 'Archived Client')
      cleanup.push(archived.close)
      const tokens = await delegate(
        page,
        archived,
        resource,
        false,
        large
          ? async () => {
              await page.getByRole('button', { name: 'Select all current tools' }).click()
              const overflow = await openConsentConnection(page, 'Overflow notes')
              const search = overflow.getByRole('searchbox')
              const searchable = await search.isVisible()
              if (searchable) {
                await search.fill('read-note-96')
              }

              await overflow.getByRole('checkbox', { name: 'read-note-96', exact: true }).uncheck()
              if (searchable) {
                await expect(page.getByRole('status')).toContainText('4096 tools selected')
              } else {
                await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(4096)
              }
            }
          : undefined,
      )
      const oldMcp = await connectMcp(resource, tokens.access_token)
      cleanup.push(oldMcp.close.bind(oldMcp))
      const originalInventory = await inventory(oldMcp)
      const kept = originalInventory.find((entry) => entry.connectionName === connectionName)
      if (!kept) {
        throw new Error('Expected the archived Connection in Client inventory.')
      }

      const allowed = await findTool(oldMcp, kept.connectionId, chosenTool)
      const denied = await findTool(oldMcp, kept.connectionId, omittedTool)
      await invoke(oldMcp, allowed)
      await app.stop()
      const archive = join(directory, 'client-grants.pby')
      const exported = await installation
        .launch(
          [
            'backup',
            'export',
            '--data-dir',
            installation.dataDir,
            '--output',
            archive,
            '--backup-secret-stdin',
          ],
          false,
          restoreBackupSecret,
          {},
          sourceLauncher,
        )
        .result()
      expect(exported.code, exported.stderr).toBe(0)

      if (large && sourceLauncher) {
        await app.start().ready()
        expect(await inventory(oldMcp)).toEqual(originalInventory)
        await invoke(oldMcp, allowed)
        await app.stop()
      }

      const target = database ? await createPostgresDatabase() : undefined
      if (target) {
        cleanup.push(target.dispose)
      }
      const environment = target ? { PATCHBAY_DATABASE_URL: target.url } : {}
      const destination = join(directory, 'restored')
      const restore = (input: string) => {
        return installation
          .launch(
            [
              'backup',
              'restore',
              '--input',
              input,
              '--data-dir',
              destination,
              '--origin',
              url,
              '--backup-secret-stdin',
              '--yes',
              '--json',
            ],
            false,
            restoreBackupSecret,
            environment,
          )
          .result()
      }

      app.upstream.calls.length = 0
      if (large && backend === 'PostgreSQL') {
        const oversized = join(directory, 'oversized-client-grant.pby')
        await transformArtifact(archive, oversized, restoreBackupSecret, ({ components }) => {
          const snapshot = JSON.parse(components[2]?.toString() ?? '')
          const [authorization] = snapshot.user_client_authorization
          const omitted = snapshot.connection_tool.find(
            (tool: { connection_id: string; name: string }) => {
              return tool.connection_id === kept.connectionId && tool.name === 'read-note-96'
            },
          )
          authorization.connection_grants[kept.connectionId][omitted.id] = {
            selectedFingerprint: omitted.fingerprint,
            selectedRevision: omitted.observation_revision,
          }
          expect(Buffer.byteLength(JSON.stringify(authorization))).toBeLessThan(1024 * 1024)
          components[2] = Buffer.from(JSON.stringify(snapshot))
        })
        const refused = await restore(oversized)
        expect(refused.code, refused.stderr).toBe(1)
        expect(refused.stderr).toContain('BACKUP_INVALID')
        await expect(access(destination)).rejects.toMatchObject({ code: 'ENOENT' })
        expect(app.upstream.calls).toEqual([])
      }

      const restored = await restore(archive)
      expect(restored.code, restored.stderr).toBe(0)
      const report = restoreReportSchema.parse(JSON.parse(restored.stdout))
      expect(report.resetCounts.user_client_authorization).toBe(1)
      expect(report.connections).toMatchObject(
        expect.arrayContaining([
          expect.objectContaining({ id: kept.connectionId, state: 'review-required' }),
        ]),
      )
      expect(app.upstream.calls).toEqual([])

      const setupFile = join(directory, 'restored-setup')
      const setup = await installation
        .launch(
          ['operator', 'setup', '--data-dir', destination, '--output', setupFile],
          false,
          undefined,
          environment,
        )
        .result()
      expect(setup.code, setup.stderr).toBe(0)
      await app.start(undefined, destination, environment).ready()
      const archivedAccess = await fetch(resource, {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      })
      expect(archivedAccess.status).toBe(401)
      expect((await archived.refresh(tokens.refresh_token, resource)).ok).toBe(false)
      expect((await page.request.get(`${url}/api/workspaces`)).ok()).toBe(false)

      const freshPage = await browser.newPage()
      cleanup.push(() => freshPage.context().close())
      await app.claim(freshPage, setupFile)
      const detail = `${url}${personal}/connections/${kept.connectionId}`
      await freshPage.goto(detail)
      await freshPage.getByRole('button', { name: 'Confirm archived binding' }).click()
      await expect(
        freshPage.getByRole('heading', { name: 'Review archived Connection' }),
      ).toHaveCount(0)
      await app.probe(freshPage, { url: `${url}/api${personal}/connections/${kept.connectionId}` })
      const freshClient = await personalClient(url, 'Fresh Client')
      cleanup.push(freshClient.close)
      const fresh = await delegate(freshPage, freshClient, resource, false, async () => {
        await selectConsentTool(freshPage, connectionName, chosenTool)
      })
      const mcp = await connectMcp(resource, fresh.access_token)
      cleanup.push(mcp.close.bind(mcp))
      expect(await inventory(mcp)).toEqual([kept])
      app.upstream.calls.length = 0
      await assertToolDenied(mcp, denied)
      expect(app.upstream.calls).toEqual([])
      await invoke(mcp, allowed)
      expect(app.upstream.calls.filter(({ method }) => method === 'tools/call')).toMatchObject([
        {
          authorization: `Bearer ${large ? 'overflow-fixture' : 'legacy-credential'}`,
          toolName: chosenTool,
        },
      ])
      await app.stop()
    } finally {
      await Promise.allSettled(cleanup.reverse().map((close) => close()))
      await installation.dispose()
      await database?.dispose()
    }
  })
}

test('SQLite upgrade preserves an installation-level Access Group authorization', async ({
  installation,
  page,
}) => {
  test.skip(!launcher, 'Set PATCHBAY_PRE_CLIENT_GRANTS_LAUNCHER to the retained release.')
  test.setTimeout(60_000)
  const app = await consumerInstallation(installation, installation.url, [], launcher)
  const upstream = await upstreamFixture()
  const client = await controlledClient(installation.url)

  try {
    upstream.controls.tools = [searchTool]
    const connections = `${installation.url}/api/management/v1/connections`
    const created = await fetch(connections, {
      method: 'POST',
      headers: app.headers,
      body: JSON.stringify({
        ...workspaceConnectionSettings('Access Group notes', 'owner-profile-credential'),
        endpoint: upstream.endpoint,
        network: 'internal',
        allowPlaintextCredentials: true,
      }),
    })
    expect(created.status).toBe(200)
    const { id } = await created.json()
    const group = await app.group('Retained Access Group')
    const grant = await fetch(
      `${installation.url}/api/management/v1/access-groups/${group.id}/grants/${id}`,
      {
        method: 'PUT',
        headers: app.headers,
        body: JSON.stringify({ revision: group.revision, mode: 'all' }),
      },
    )
    expect(grant.status).toBe(200)
    const tokens = await client.enroll(page, group.resource, group.password)
    const mcp = await connectMcp(group.resource, tokens.access_token)
    try {
      const target = await findTool(mcp, id, 'search')
      await invoke(mcp, target)
      await app.server.stop()
      upstream.calls.length = 0
      await app.serve().ready()
      const refreshed = await client.refresh(tokens.refresh_token, group.resource)
      expect(refreshed.status, await refreshed.clone().text()).toBe(200)
      expect(upstream.calls).toEqual([])
      const refreshedTokens = await refreshed.json()
      const next = await connectMcp(group.resource, refreshedTokens.access_token)
      try {
        await invoke(next, target)
        expect(upstream.calls.filter(({ method }) => method === 'tools/call')).toMatchObject([
          { authorization: 'Bearer owner-profile-credential', toolName: 'search' },
        ])
      } finally {
        await next.close()
      }
    } finally {
      await mcp.close()
    }
  } finally {
    await client.close()
    await upstream.close()
  }
})

async function inventory(mcp: Awaited<ReturnType<typeof connectMcp>>) {
  const result = await mcp.callTool({ name: 'patchbay.search', arguments: { kind: 'connections' } })
  return connectionInventoryOutputSchema.parse(result.structuredContent).connections
}

async function grantMember(page: Page, url: string, selected: string[] = []) {
  await page.goto(`${url}/access`)
  const row = page.getByRole('row').filter({ hasText: friend.email })
  await row.getByRole('button', { name: 'Edit grant' }).click()
  const mode = selected.length ? 'Selected tools' : 'All tools'
  await page.getByRole('radio', { name: mode, exact: true }).check()
  for (const tool of selected) {
    await page.getByRole('checkbox', { name: tool, exact: true }).check()
  }
  await page.getByRole('button', { name: 'Save grant' }).click()
  await expect(row.getByText(mode, { exact: true })).toBeVisible()
}

async function invoke(
  mcp: Awaited<ReturnType<typeof connectMcp>>,
  target: Awaited<ReturnType<typeof findTool>>,
) {
  const result = await mcp.callTool({
    name: 'patchbay.call',
    arguments: { ...target, arguments: {} },
  })
  expect(result.content).toEqual([{ type: 'text', text: 'Selected account result' }])
}

for (const backend of ['SQLite', 'PostgreSQL']) {
  test(`${backend} upgrade refusal leaves the prior release usable above 4,096 tools`, async ({
    page,
  }) => {
    test.skip(!launcher, 'Set PATCHBAY_PRE_CLIENT_GRANTS_LAUNCHER to the retained release.')
    test.skip(backend === 'PostgreSQL' && !postgresBin, 'Set PATCHBAY_TEST_POSTGRES_BIN.')
    test.setTimeout(120_000)
    const database = backend === 'PostgreSQL' ? await createPostgresDatabase() : undefined
    const installation = await createInstallation(
      database ? { PATCHBAY_DATABASE_URL: database.url } : {},
    )
    const cleanup: Array<() => Promise<unknown>> = []

    try {
      const { url } = installation
      const app = await personalInstallation(installation, { ...(launcher && { launcher }) })
      cleanup.push(app.close)
      await app.claim(page)
      const personal = new URL(page.url()).pathname
      await observeCapacity(app, page, personal, 97)
      const client = await personalClient(url, 'Too many tools')
      cleanup.push(client.close)
      const resource = `${url}/mcp`
      const tokens = await delegate(page, client, resource)
      const mcp = await connectMcp(resource, tokens.access_token)
      cleanup.push(mcp.close.bind(mcp))
      const before = await inventory(mcp)
      const overflow = before.find(({ connectionName }) => connectionName === 'Overflow notes')
      expect(overflow).toBeDefined()
      const target = await findTool(mcp, overflow?.connectionId ?? '', 'read-note-96')
      await invoke(mcp, target)

      await app.stop()
      app.upstream.calls.length = 0
      const rejected = await app.start().result()
      expect(rejected.code, rejected.stderr).toBe(1)
      expect(rejected.stderr).toMatch(
        /Client Authorization [A-Za-z0-9_-]+ exceeds the upgrade limit/,
      )
      expect(rejected.stderr).toContain('Return to the prior Patchbay release')
      expect(rejected.stderr).toContain("narrow this Client's Workspace access, or revoke it")
      expect(rejected.stderr).not.toContain('overflow-fixture')
      expect(app.upstream.calls).toEqual([])

      await app.start(launcher).ready()
      expect(await inventory(mcp)).toEqual(before)
      const details = await page.request.get(
        `${url}/api${personal}/connections/${target.connectionId}`,
      )
      expect(details.status()).toBe(200)
      expect(await details.json()).toMatchObject({
        endpoint: 'https://mcp.notion.com/mcp',
        id: target.connectionId,
        name: 'Overflow notes',
      })
      expect(app.upstream.calls).toEqual([])
      await invoke(mcp, target)
      expect(app.upstream.calls.filter(({ method }) => method === 'tools/call')).toMatchObject([
        { authorization: 'Bearer overflow-fixture', toolName: 'read-note-96' },
      ])

      await page.goto(`${url}/clients`)
      await openClientAction(page, 'Too many tools', 'Revoke')
      await page.getByRole('button', { name: 'Confirm revocation' }).click()
      await expect(page.getByRole('row').filter({ hasText: 'Too many tools' })).toContainText(
        'Revoked',
      )
      await app.restart()
      const invalid = await client.refresh(tokens.refresh_token, resource)
      expect(invalid.status).toBe(400)
      const fresh = await delegate(page, client, resource, false, async () => {
        await selectConsentTool(page, 'Overflow notes', 'read-note-96')
      })
      const freshMcp = await connectMcp(resource, fresh.access_token)
      cleanup.push(freshMcp.close.bind(freshMcp))
      expect(await inventory(freshMcp)).toEqual([overflow])
      await invoke(freshMcp, target)
    } finally {
      await Promise.allSettled(cleanup.reverse().map((close) => close()))
      await installation.dispose()
      await database?.dispose()
    }
  })

  test(`${backend} upgrade preserves saved Client access and requires explicit grants for later tools`, async ({
    page,
    browser,
  }) => {
    test.skip(!launcher, 'Set PATCHBAY_PRE_CLIENT_GRANTS_LAUNCHER to the retained release.')
    test.skip(backend === 'PostgreSQL' && !postgresBin, 'Set PATCHBAY_TEST_POSTGRES_BIN.')
    test.setTimeout(120_000)
    const database = backend === 'PostgreSQL' ? await createPostgresDatabase() : undefined
    const installation = await createInstallation(
      database ? { DATABASE_URL: database.url, AUTH_SECRET: randomBytes(32).toString('hex') } : {},
    )
    const member = await browser.newPage()
    const cleanup: Array<() => Promise<unknown>> = []
    try {
      const { url } = installation
      const resource = `${url}/mcp`
      const app = await personalInstallation(installation, { ...(launcher && { launcher }) })
      cleanup.push(app.close)
      await app.claim(page)
      await app.github.intercept(member.context())
      const studio = await createGrantStudio(page, 'Retained Studio')
      await joinGrantStudio(page, member, app.github, friend, 'Workspace Member', url + studio)
      const excluded = await createGrantStudio(page, 'Excluded Studio')
      await joinGrantStudio(page, member, app.github, friend, 'Workspace Member', url + excluded)
      await visitPersonalWorkspace(member)
      const personalPath = new URL(member.url()).pathname
      app.upstream.controls.tools = [searchTool, fetchTool]
      const personal = await app.connect(
        member,
        personalPath,
        'Retained Personal',
        'retained-personal',
      )
      const unobserved = await app.connect(
        member,
        personalPath,
        'Retained Unobserved',
        'retained-unobserved',
      )
      const shared = await app.connect(page, studio, 'Retained Shared', 'retained-shared')
      const excludedConnection = await app.connect(
        page,
        excluded,
        'Excluded Connection',
        'excluded',
      )
      const admin = await browser.newPage()
      cleanup.push(() => admin.context().close())
      await app.github.intercept(admin.context())
      await page.goto(url + studio)
      await joinGrantStudio(page, admin, app.github, departing, 'Workspace Admin', url + studio)
      const paused = await app.connect(
        admin,
        studio,
        'Departing Connection',
        'departing-credential',
      )
      await app.probe(member, personal)
      await app.probe(page, shared)
      await app.probe(page, excludedConnection)
      await app.probe(admin, paused)
      await grantMember(page, `${url}${studio}/connections/${shared.connectionId}`, [
        'search',
        'fetch',
      ])
      await grantMember(page, `${url}${excluded}/connections/${excludedConnection.connectionId}`)
      await grantMember(page, `${url}${studio}/connections/${paused.connectionId}`)

      const client = await personalClient(url, 'Retained Client')
      cleanup.push(client.close)
      const tokens = await delegate(member, client, resource)
      await member.goto(`${url}/clients`)
      const editor = await openClientEditor(member, 'Retained Client')
      const excludedWorkspace = editor.getByRole('checkbox', { name: 'Excluded Studio (Shared)' })
      await expect(excludedWorkspace).toBeChecked()
      await excludedWorkspace.click()
      await expect(excludedWorkspace).not.toBeChecked()
      const mcp = await connectMcp(resource, tokens.access_token)
      cleanup.push(mcp.close.bind(mcp))
      const staleMemberSelection = await findTool(mcp, shared.connectionId, 'fetch')
      app.upstream.controls.scopedTools = { 'Bearer retained-shared': [searchTool] }
      await app.probe(page, shared)
      delete app.upstream.controls.scopedTools
      await app.probe(page, shared)
      await assertToolDenied(mcp, staleMemberSelection)
      const priorPausedTool = await findTool(mcp, paused.connectionId, 'search')
      await page.goto(url + studio)
      const departingRow = page.getByRole('row').filter({
        has: page.getByRole('cell', { name: departing.login, exact: true }),
      })
      await departingRow.getByRole('button', { name: 'Remove member' }).click()
      await page.getByRole('alertdialog').getByRole('button', { name: 'Remove member' }).click()
      await expect(departingRow).toHaveCount(0)
      const pausedResponse = await page.request.get(paused.url)
      expect(pausedResponse.status()).toBe(200)
      const pausedDetails: { revision: number } = await pausedResponse.json()
      expect(pausedDetails).toMatchObject({ paused: true })
      await assertToolDenied(mcp, priorPausedTool)
      const before = await inventory(mcp)
      expect(before.map(({ connectionId }) => connectionId).sort()).toEqual(
        [personal.connectionId, shared.connectionId, unobserved.connectionId].sort(),
      )
      const personalSearch = await findTool(mcp, personal.connectionId, 'search')
      const sharedSearch = await findTool(mcp, shared.connectionId, 'search')
      await invoke(mcp, personalSearch)
      await invoke(mcp, sharedSearch)

      app.upstream.controls.mode = 'malformed'
      app.upstream.calls.length = 0
      await app.restart()
      expect(await inventory(mcp)).toEqual(before)
      expect(app.upstream.calls).toEqual([])
      app.upstream.controls.mode = 'normal'
      const refresh = await client.refresh(tokens.refresh_token, resource)
      expect(refresh.status, await refresh.clone().text()).toBe(200)
      const refreshedTokens = await refresh.json()
      const refreshed = await connectMcp(resource, refreshedTokens.access_token)
      cleanup.push(refreshed.close.bind(refreshed))
      await invoke(refreshed, personalSearch)
      await invoke(refreshed, sharedSearch)
      expect(app.upstream.calls.filter(({ method }) => method === 'tools/call')).toMatchObject([
        { authorization: 'Bearer retained-personal', toolName: 'search' },
        { authorization: 'Bearer retained-shared', toolName: 'search' },
      ])
      expect(client.callbacks).toHaveLength(1)

      app.upstream.controls.tools = [searchTool, fetchTool, { ...searchTool, name: 'archive' }]
      const added = await app.connect(member, personalPath, 'New Personal', 'new-personal')
      await app.probe(member, added)
      await app.probe(member, unobserved)
      await app.probe(member, personal)
      await grantMember(page, `${url}${studio}/connections/${shared.connectionId}`)
      const replacement = await page.request.patch(paused.url, {
        headers: app.headers,
        data: {
          ...workspaceConnectionSettings('Departing Connection', 'replacement-credential'),
          revision: pausedDetails.revision,
        },
      })
      expect(replacement.ok(), await replacement.text()).toBe(true)
      await app.probe(page, paused)
      const reference = await personalClient(url, 'Reference Client')
      cleanup.push(reference.close)
      const referenceTokens = await delegate(member, reference, resource, false, async () => {
        await member.getByRole('button', { name: 'Select all current tools' }).click()
      })
      const referenceMcp = await connectMcp(resource, referenceTokens.access_token)
      cleanup.push(referenceMcp.close.bind(referenceMcp))
      const newlyObserved = await findTool(referenceMcp, unobserved.connectionId, 'search')
      const denied = [
        newlyObserved,
        await findTool(referenceMcp, personal.connectionId, 'archive'),
        await findTool(referenceMcp, added.connectionId, 'search'),
        await findTool(referenceMcp, shared.connectionId, 'fetch'),
        await findTool(referenceMcp, excludedConnection.connectionId, 'search'),
        await findTool(referenceMcp, paused.connectionId, 'search'),
      ]
      app.upstream.calls.length = 0
      for (const target of denied) {
        await assertToolDenied(refreshed, target)
      }
      expect(app.upstream.calls).toEqual([])
      expect(await inventory(refreshed)).toEqual(before)

      await member.goto(`${url}${personalPath}/connections/${unobserved.connectionId}/access`)
      const row = member.getByRole('row').filter({ hasText: 'Retained Client' })
      await row.getByRole('button', { name: 'Edit grant' }).click()
      await member.getByRole('checkbox', { name: 'search', exact: true }).check()
      await member.getByRole('button', { name: 'Save grant' }).click()
      await expect(row).toContainText('1 of 3 tools')
      await invoke(refreshed, newlyObserved)
    } finally {
      await Promise.allSettled(cleanup.reverse().map((close) => close()))
      await member.context().close()
      await installation.dispose()
      await database?.dispose()
    }
  })
}

async function observeCapacity(
  app: Awaited<ReturnType<typeof personalInstallation>>,
  page: Page,
  personal: string,
  overflow: number,
) {
  const tools = Array.from({ length: 2000 }, (_, index) => {
    return { ...searchTool, name: `read-note-${index}` }
  })
  app.upstream.controls.tools = tools
  app.upstream.controls.scopedTools = { 'Bearer overflow-fixture': tools.slice(0, overflow) }

  for (const [name, credential] of [
    ['Current notes', 'current-fixture'],
    ['Archived notes', 'archive-fixture'],
    ['Overflow notes', 'overflow-fixture'],
  ] as const) {
    const saved = await app.connect(page, personal, name, credential)
    await app.probe(page, saved)
  }
}
