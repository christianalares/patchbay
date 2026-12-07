import { createHash } from 'node:crypto'
import {
  changeGrant,
  connectionSettings,
  ownerApi,
  ownerAuthorization,
  readOwnerConnection,
  readOwnerRevision,
  rpc,
} from './connection-shortcut-fixture.js'
import { controlledClient } from './consumer-client.js'
import { consumerInstallation, initialize } from './consumer-installation.js'
import { expect, test } from './installation.js'
import { identifier, password } from './management.js'
import { upstreamFixture } from './upstream.js'

const patchbayId = '11d25d87-0dc3-4086-9f0a-79e4e1e48a49'
const listId = 'd27a9c50-545b-48b9-8818-df33620eac27'
const getId = 'a8cd2250-c7ea-4a62-9399-c2e950dbd3bb'

test('enrolled clients discover Patchbay operations while an upstream fails', async ({
  installation,
  page,
}) => {
  const app = await consumerInstallation(installation)
  const upstream = await upstreamFixture()
  const client = await controlledClient(installation.url)
  try {
    const group = await app.group('Shortcut readers')
    const owner = ownerApi(app)
    const created = await owner(
      'connections',
      'POST',
      connectionSettings('Patchbay', upstream.endpoint),
    )
    const external = readOwnerConnection(created)
    await changeGrant(owner, group.id, external.id, 'all')
    const tokens = await client.enroll(page, group.resource, group.password)
    const initialized = await initialize(group.resource, tokens.access_token)
    expect(initialized.status).toBe(200)
    expect(await initialized.text()).toContain('The Built-in Patchbay Connection')
    const invoke = (name: string, args = {}) => {
      return rpc(group.resource, tokens.access_token, name, args)
    }
    const listed = await invoke('tools/list')
    expect(listed.body.result.tools.map((tool: { name: string }) => tool.name)).toEqual([
      'patchbay.call',
      'patchbay.describe',
      'patchbay.search',
    ])
    expect(listed.body.result.tools[2].description).toContain('{"kind":"built-in-tools"}')
    expect(listed.body.result.tools[2].description).toContain('{"kind":"connections"}')

    await app.server.stop()
    await app.serve().ready()
    upstream.controls.mode = 'malformed'
    const before = upstream.calls.length
    const bootstrap = await invoke('patchbay.search', {
      query: '  pAtChBaY sKiLlS  ',
    })
    const operations = [
      { connectionId: patchbayId, toolId: getId, toolName: 'skills.get' },
      { connectionId: patchbayId, toolId: listId, toolName: 'skills.list' },
    ]
    expect(
      bootstrap.body.result?.structuredContent?.items,
      JSON.stringify(bootstrap.body),
    ).toMatchObject(operations)
    expect(listed.body.result.tools[2].description).toContain('Patchbay skills')
    const scoped = await invoke('patchbay.search', {
      connectionId: patchbayId,
    })
    expect(scoped.body.result.structuredContent.items).toMatchObject([
      operations[0],
      { connectionId: patchbayId, toolName: 'connections.list' },
      operations[1],
    ])
    const builtIn = (args = {}) => invoke('patchbay.search', { kind: 'built-in-tools', ...args })
    const builtInPage = await builtIn()
    expect(builtInPage.body.result?.structuredContent).toEqual(scoped.body.result.structuredContent)
    const limited = await builtIn({ limit: 2 })
    const { items, nextCursor } = limited.body.result.structuredContent
    expect(items).toHaveLength(2)
    expect(nextCursor).toEqual(expect.any(String))
    const continued = await builtIn({ limit: 2, cursor: nextCursor })
    expect(continued.body.result.structuredContent.items).toEqual(
      scoped.body.result.structuredContent.items.slice(2),
    )
    const conflicting = await builtIn({ connectionId: external.id })
    expect(conflicting.body.error?.data.code).toBe('INPUT_INVALID')
    const explicitFilter = await builtIn({ query: 'UTF-8' })
    expect(explicitFilter.body.result.structuredContent.items).toMatchObject([operations[0]])
    const filtered = await invoke('patchbay.search', {
      connectionId: patchbayId,
      query: 'UTF-8',
    })
    expect(filtered.body.result.structuredContent.items).toMatchObject([operations[0]])
    const described = await invoke('patchbay.describe', {
      connectionId: patchbayId,
      toolId: listId,
    })
    expect(described.body.result.structuredContent).toMatchObject({
      ...operations[1],
      untrusted: false,
      classification: { value: 'read-only', provenance: 'release' },
      definitionFingerprint: bootstrap.body.result.structuredContent.items[1].definitionFingerprint,
      description: expect.stringContaining('Patchbay skills'),
      inputSchema: { type: 'object', additionalProperties: false },
    })
    expect(described.body.result.structuredContent.inputSchema.required).toBeUndefined()
    expect(upstream.calls).toHaveLength(before)

    const inventory = {
      connections: [
        {
          connectionId: external.id,
          connectionName: 'Patchbay',
          providerName: 'Fixture',
        },
      ],
    }
    const listedConnections = await invoke('patchbay.search', { kind: 'connections' })
    expect(listedConnections.body.result?.structuredContent).toEqual(inventory)
    const inventorySearch = await invoke('patchbay.search', { query: 'Patchbay connections' })
    const { connectionId, toolId, definitionFingerprint } =
      inventorySearch.body.result.structuredContent.items[0]
    const inventoryTarget = { connectionId, toolId, definitionFingerprint, arguments: {} }
    const called = await invoke('patchbay.call', inventoryTarget)
    expect(called.body.result?.structuredContent).toEqual(inventory)
    expect(upstream.calls).toHaveLength(before)

    for (const args of [
      { query: 'Patchbay' },
      { query: 'Patchbay skills', connectionId: external.id },
    ]) {
      const ordinary = await invoke('patchbay.search', args)
      expect(ordinary.body.error?.data.code).toBe('UPSTREAM_INVALID_RESULT')
    }
    expect(upstream.calls.length).toBeGreaterThan(before)

    await changeGrant(owner, group.id, external.id)
    const afterRemoval = await invoke('patchbay.call', inventoryTarget)
    expect(afterRemoval.body.result?.structuredContent).toEqual({ connections: [] })
    expect((await builtIn()).body.result.structuredContent).toEqual(
      builtInPage.body.result.structuredContent,
    )
  } finally {
    await client.close()
    await upstream.close()
  }
})

test('Owners see the installed Patchbay Connection and external management rejects its IDs', async ({
  installation,
  page,
}) => {
  const app = await consumerInstallation(installation)
  const owner = ownerApi(app)
  const group = await app.group('Owner verification')
  await page.goto(`${installation.url}/connections`)
  await expect(page).toHaveURL(`${installation.url}/login?returnTo=%2Fconnections`)
  await expect(page.getByRole('region', { name: 'Built-in Connections' })).toHaveCount(0)
  await page.getByLabel('Email', { exact: true }).fill(identifier)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()

  const builtIn = page.getByRole('region', { name: 'Built-in Connections' })
  await expect(builtIn.getByRole('heading', { name: 'Patchbay', exact: true })).toBeVisible()
  await expect(builtIn.getByText('Installed', { exact: true })).toBeVisible()
  await expect(builtIn.getByText('skills.list', { exact: true })).toBeVisible()
  await expect(builtIn.getByText('skills.get', { exact: true })).toBeVisible()
  await expect(builtIn.getByRole('button')).toHaveCount(0)
  await builtIn.getByRole('link', { name: 'Inspect Patchbay' }).click()
  const nav = page.getByRole('navigation', { name: 'Patchbay navigation' })
  await expect(nav.getByRole('link')).toHaveText(['Overview', 'Tools'])
  await expect(page.getByRole('link', { name: 'View Access Groups' })).toBeVisible()
  await page
    .context()
    .grantPermissions(['clipboard-read', 'clipboard-write'], { origin: installation.url })
  await page.getByRole('button', { name: 'Copy sync prompt' }).click()
  await expect(page.getByText('Prompt copied.', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('Sync my Patchbay skills')
  await nav.getByRole('link', { name: 'Tools' }).click()
  await expect(page.getByRole('table', { name: 'skills.list inputs' })).toBeVisible()
  await expect(page.getByRole('table', { name: 'skills.get inputs' })).toContainText('revision')
  await expect(page.getByRole('table', { name: 'connections.list inputs' })).toBeVisible()
  await page
    .getByRole('navigation', { name: 'breadcrumb', exact: true })
    .getByRole('link', { name: 'Connections', exact: true })
    .click()

  const external = await owner('connections')
  expect(external.status).toBe(200)
  expect(external.body).toEqual([])
  for (const id of [patchbayId, listId, getId]) {
    const path = `connections/${id}`
    const grants = `access-groups/${group.id}/grants/${id}`
    const results = [
      await owner(path),
      await owner(path, 'PATCH', {
        ...connectionSettings('Replacement', 'https://example.test/mcp'),
        revision: 1,
      }),
      await owner(path, 'DELETE', { revision: 1 }),
      await owner(grants, 'PUT', { revision: group.revision, mode: 'all' }),
      await owner(grants, 'DELETE', { revision: group.revision }),
    ]
    for (const result of results) {
      expect(result.status, JSON.stringify(result.body)).toBe(409)
      expect(result.body).toMatchObject({
        error: { code: 'CONNECTION_UNAVAILABLE' },
      })
    }
  }
  const policy = await owner(`access-groups/${group.id}`)
  expect(policy.body).toMatchObject({ grants: [] })
  await page.reload()
  await expect(builtIn.getByText('Installed', { exact: true })).toBeVisible()
})

test('the installed Patchbay Connection remains visible while inventory totals are unavailable', async ({
  installation,
  page,
}) => {
  const app = await consumerInstallation(installation)
  const owner = ownerApi(app)
  const name = 'External inventory fixture'
  const created = await owner(
    'connections',
    'POST',
    connectionSettings(name, 'https://example.test/mcp'),
  )
  expect(created.status).toBe(200)

  await page.goto(`${installation.url}/login`)
  await page.getByLabel('Email', { exact: true }).fill(identifier)
  await page.getByLabel('Password', { exact: true }).fill(password)
  const inventory = page.waitForResponse(async (response) => {
    if (
      response.request().method() !== 'GET' ||
      !new URL(response.url()).pathname.startsWith('/_serverFn/')
    ) {
      return false
    }

    const body = await response.text()

    return body.includes(name)
  })
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  const loaded = await inventory
  const external = page.getByRole('link', {
    name: `Inspect ${name}`,
    exact: true,
  })
  await expect(external).toBeVisible()

  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(loaded.url(), async (route) => {
    await held
    await route.abort('failed')
  })
  const builtIn = page.getByRole('region', { name: 'Built-in Connections' })
  const all = page.getByRole('button', { name: /^All/ })
  const needsAttention = page.getByRole('button', { name: /^Needs attention/ })
  try {
    await page.reload()
    await expect(page.getByRole('status')).toContainText('Loading Connections')
    await expect(builtIn.getByText('Installed', { exact: true })).toBeVisible()
    await expect(all).toHaveCount(0)
    await expect(needsAttention).toHaveCount(0)
  } finally {
    release()
  }

  const retry = page.getByRole('button', { name: 'Retry', exact: true })
  await expect(retry).toBeVisible()
  await expect(builtIn.getByText('Installed', { exact: true })).toBeVisible()
  await expect(all).toHaveCount(0)
  await expect(needsAttention).toHaveCount(0)

  await page.unroute(loaded.url())
  await retry.click()
  await expect(external).toBeVisible()
  await expect(all).toHaveAccessibleName(/^All\s*2$/)
  await expect(needsAttention).toHaveAccessibleName(/^Needs attention\s*0$/)
})

async function shortcutCalls(resource: string, token: string, toolId: string) {
  const target = { connectionId: patchbayId, toolId }
  const described = await rpc(resource, token, 'patchbay.describe', target)
  const definitionFingerprint = described.body.result?.structuredContent?.definitionFingerprint
  expect(definitionFingerprint, JSON.stringify(described.body)).toMatch(/^sha256:[a-f0-9]{64}$/)

  return (args = {}, fingerprint = definitionFingerprint) => {
    return rpc(resource, token, 'patchbay.call', {
      ...target,
      definitionFingerprint: fingerprint,
      arguments: args,
    })
  }
}

test('the live catalog pages all grants and requires restart when its snapshot changes', async ({
  installation,
  page,
}) => {
  const app = await consumerInstallation(installation)
  const owner = ownerApi(app)
  const upstream = await upstreamFixture()
  const client = await controlledClient(installation.url)
  const sibling = await controlledClient(installation.url, 'Independent connection shortcut reader')
  try {
    const group = await app.group('Work shortcuts')
    const other = await app.group('Private shortcuts')
    const tokens = await client.enroll(page, group.resource, group.password)
    const siblingTokens = await sibling.enroll(page, group.resource)
    const privateTokens = await client.enroll(page, other.resource, other.password)
    const list = await shortcutCalls(group.resource, tokens.access_token, listId)
    const siblingList = await shortcutCalls(group.resource, siblingTokens.access_token, listId)
    const privateList = await shortcutCalls(other.resource, privateTokens.access_token, listId)
    const { installationId } = await installation.status()
    const empty = await list()
    expect(empty.body.result?.structuredContent, JSON.stringify(empty.body)).toEqual({
      version: 1,
      installationId,
      groupId: group.id,
      groupName: 'Work shortcuts',
      entries: [],
      complete: true,
    })

    const selectedResponse = await owner(
      'connections',
      'POST',
      connectionSettings('Notion.Work', upstream.endpoint),
    )
    const rejectedResponse = await owner(
      'connections',
      'POST',
      connectionSettings('Patchbay', upstream.endpoint),
    )
    const privateResponse = await owner(
      'connections',
      'POST',
      connectionSettings('Private', upstream.endpoint),
    )
    const selected = readOwnerConnection(selectedResponse)
    const rejected = readOwnerConnection(rejectedResponse)
    const privateConnection = readOwnerConnection(privateResponse)
    await changeGrant(owner, group.id, selected.id, 'selected')
    const noSelectedTools = await rpc(group.resource, tokens.access_token, 'patchbay.search', {
      connectionId: selected.id,
    })
    expect(noSelectedTools.body.result.structuredContent.items).toEqual([])
    await changeGrant(owner, group.id, rejected.id, 'all')
    await changeGrant(owner, other.id, privateConnection.id, 'all')
    upstream.controls.mode = 'unauthorized'
    const failed = await rpc(group.resource, tokens.access_token, 'patchbay.search', {
      connectionId: rejected.id,
    })
    expect(failed.body.error?.data.code).toBe('CONNECTION_REAUTH_REQUIRED')
    const inspected = await owner(`connections/${rejected.id}`)
    expect(inspected.body).toMatchObject({
      credential: { status: 'reauth-required' },
    })
    const before = upstream.calls.length

    const metadata = {
      version: 1,
      installationId,
      groupId: group.id,
      groupName: 'Work shortcuts',
    }
    const expected = [selected, rejected]
      .map((connection) => {
        return {
          kind: 'connection-shortcut',
          connectionId: connection.id,
          connectionName: connection.name,
          name: connection.name === 'Patchbay' ? 'pbc-patchbay' : 'pbc-notion-work',
          revision: expect.stringMatching(/^sha256:[a-f0-9]{64}$/),
        }
      })
      .sort((a, b) => a.connectionId.localeCompare(b.connectionId))
    const first = await list({ limit: 1 })
    const firstPage = first.body.result.structuredContent
    expect(firstPage).toEqual({
      ...metadata,
      entries: [expected[0]],
      complete: false,
      nextCursor: expect.any(String),
    })
    expect(JSON.parse(first.body.result.content[0].text)).toEqual(firstPage)
    const { nextCursor: cursor } = firstPage
    const next = await list({ limit: 1, cursor })
    expect(next.body.result.structuredContent).toEqual({
      ...metadata,
      entries: [expected[1]],
      complete: true,
    })

    for (const invalid of [
      await list({ limit: 1, cursor: `${cursor}.extra` }),
      await list({ limit: 1, cursor: '' }),
      await list({ limit: 2, cursor }),
      await privateList({ limit: 1, cursor }),
      await siblingList({ limit: 1, cursor }),
    ]) {
      expect(invalid.body.error).toMatchObject({
        code: -32602,
        data: { code: 'SKILL_CATALOG_CHANGED' },
      })
    }
    const privateCatalog = await privateList()
    expect(privateCatalog.body.result.structuredContent).toMatchObject({
      groupId: other.id,
      groupName: 'Private shortcuts',
      complete: true,
      entries: [{ connectionId: privateConnection.id }],
    })

    const current = await owner(`access-groups/${group.id}`)
    const revision = readOwnerRevision(current)
    const renamed = await owner(`access-groups/${group.id}`, 'PATCH', {
      revision,
      name: 'Renamed shortcuts',
    })
    expect(renamed.status).toBe(200)
    const staleName = await list({ limit: 1, cursor })
    expect(staleName.body.error).toMatchObject({
      code: -32602,
      data: { code: 'SKILL_CATALOG_CHANGED' },
    })
    const retry = await list({ limit: 1 })
    expect(retry.body.result.structuredContent).toMatchObject({
      groupName: 'Renamed shortcuts',
      complete: false,
    })
    await changeGrant(owner, group.id, selected.id)
    const staleGrant = await list({
      limit: 1,
      cursor: retry.body.result.structuredContent.nextCursor,
    })
    expect(staleGrant.body.error).toMatchObject({
      code: -32602,
      data: { code: 'SKILL_CATALOG_CHANGED' },
    })
    const updated = await list({ limit: 1 })
    expect(updated.body.result.structuredContent).toEqual({
      ...metadata,
      groupName: 'Renamed shortcuts',
      entries: [expected.find((entry) => entry.connectionId === rejected.id)],
      complete: true,
    })
    const invalid = await list({ limit: 0, groupId: other.id })
    expect(invalid.body.error?.data.code).toBe('INPUT_INVALID')
    expect(upstream.calls).toHaveLength(before)
  } finally {
    await sibling.close()
    await client.close()
    await upstream.close()
  }
})

test('bundle bytes match the advertised revision and live authority controls old reads', async ({
  installation,
  page,
}) => {
  const app = await consumerInstallation(installation)
  const owner = ownerApi(app)
  const upstream = await upstreamFixture()
  const client = await controlledClient(installation.url)
  try {
    const group = await app.group('Work bundle readers')
    const other = await app.group('Private bundle readers')
    const primary = await client.enroll(page, group.resource, group.password)
    const secondary = await client.enroll(page, other.resource, other.password)
    const list = await shortcutCalls(group.resource, primary.access_token, listId)
    const get = await shortcutCalls(group.resource, primary.access_token, getId)
    const otherGet = await shortcutCalls(other.resource, secondary.access_token, getId)
    const settings = connectionSettings('Client.Audit: [Private]', upstream.endpoint)
    const created = await owner('connections', 'POST', settings)
    const saved = readOwnerConnection(created)
    const connectionId = saved.id
    await changeGrant(owner, group.id, connectionId, 'selected')

    const catalog = await list()
    const [entry] = catalog.body.result.structuredContent.entries
    const { revision } = entry
    const request = { connectionId, revision }
    const loaded = await get(request)
    const bundle = loaded.body.result?.structuredContent
    const { installationId } = await installation.status()
    expect(bundle, JSON.stringify(loaded.body)).toMatchObject({
      ...entry,
      version: 1,
      installationId,
      name: 'pbc-client-audit-private',
      files: [{ path: 'SKILL.md', encoding: 'utf-8', content: expect.any(String) }],
    })
    const { content } = bundle.files[0]
    expect(content).toMatch(/^---\nname: pbc-client-audit-private\ndescription: [^\n]+\n---\n/)
    expect(content).toContain(bundle.installationId)
    expect(content).toContain(connectionId)
    for (const untrusted of [
      settings.name,
      group.resource,
      upstream.endpoint,
      settings.credential.secret,
    ]) {
      expect(content).not.toContain(untrusted)
    }
    expect(`sha256:${createHash('sha256').update(content, 'utf8').digest('hex')}`).toBe(revision)
    expect(JSON.parse(loaded.body.result.content[0].text)).toEqual(bundle)
    const wrongInput = await get({ ...request, groupId: other.id })
    expect(wrongInput.body.error?.data.code).toBe('INPUT_INVALID')
    const staleDefinition = await get(request, `sha256:${'0'.repeat(64)}`)
    expect(staleDefinition.body.error?.data.code).toBe('TOOL_DEFINITION_CHANGED')

    const denied = await otherGet(request)
    const absent = await otherGet({
      ...request,
      connectionId: '00000000-0000-4000-8000-000000000001',
    })
    expect(denied.body.error).toMatchObject({
      code: -32602,
      data: { code: 'TOOL_UNAVAILABLE' },
    })
    expect(absent.body.error.message).toBe(denied.body.error.message)
    expect(absent.body.error.data.code).toBe(denied.body.error.data.code)
    await changeGrant(owner, other.id, connectionId, 'all')
    const shared = await otherGet(request)
    expect(shared.body.result.structuredContent).toEqual(bundle)

    const renamed = await owner(`connections/${connectionId}`, 'PATCH', {
      ...settings,
      name: 'Client Archive',
      revision: saved.revision,
    })
    expect(renamed.status).toBe(200)
    const stale = await get(request)
    expect(stale.body.error).toMatchObject({
      code: -32602,
      data: { code: 'SKILL_REVISION_CHANGED' },
    })
    const refreshed = await list()
    const [current] = refreshed.body.result.structuredContent.entries
    expect(current).toMatchObject({ connectionId, name: 'pbc-client-archive' })
    expect(current.revision).not.toBe(revision)
    const currentRequest = { connectionId, revision: current.revision }
    const currentBundle = await get(currentRequest)
    expect(currentBundle.body.result.structuredContent.revision).toBe(current.revision)
    await changeGrant(owner, group.id, connectionId)
    const removed = await get(currentRequest)
    expect(removed.body.error?.data.code).toBe('TOOL_UNAVAILABLE')
    const catalogAfterRemoval = await list()
    expect(catalogAfterRemoval.body.result.structuredContent.entries).toEqual([])
    const otherBundleAfterRemoval = await otherGet(currentRequest)
    expect(otherBundleAfterRemoval.body.result.structuredContent.revision).toBe(current.revision)

    await changeGrant(owner, group.id, connectionId, 'selected')
    const [listedAuthorization] = await app.authorizations(group.id)
    const authorization = ownerAuthorization.parse(listedAuthorization)
    expect(authorization.status).toBe('active')
    const revoked = await owner(
      `access-groups/${group.id}/authorizations/${authorization.id}`,
      'DELETE',
    )
    expect(revoked.status).toBe(200)
    const revokedCatalog = await list()
    expect(revokedCatalog.status).toBe(401)
    const revokedBundle = await get(currentRequest)
    expect(revokedBundle.status).toBe(401)
    const otherBundleAfterRevocation = await otherGet(currentRequest)
    expect(otherBundleAfterRevocation.status).toBe(200)
    expect(upstream.calls).toHaveLength(0)

    const activity = await owner('activity')
    expect(activity.status).toBe(200)
    expect(activity.body).toMatchObject({
      items: expect.arrayContaining([
        expect.objectContaining({
          connectionId: patchbayId,
          connectionName: 'Patchbay',
          toolId: getId,
          toolName: 'skills.get',
          outcome: 'success',
        }),
      ]),
    })
    const activityText = JSON.stringify(activity.body)
    for (const payload of [content, settings.credential.secret, revision]) {
      expect(activityText).not.toContain(payload)
    }
  } finally {
    await client.close()
    await upstream.close()
  }
})
