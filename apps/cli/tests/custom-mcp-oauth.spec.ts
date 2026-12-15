import { connectionIdSchema } from '@patchbay/contracts'
import type { Page } from '@playwright/test'
import { friend } from './github-fixture.js'
import { expect } from './installation.js'
import { postgresTest } from './postgres-installation.js'
import { consentWorkspaceOAuth, upstreamOAuthFixture } from './upstream-oauth.js'
import { createSharedWorkspace, workspaceInstallation } from './workspace-installation.js'

const test = postgresTest.extend<{
  mcp: {
    provider: Awaited<ReturnType<typeof upstreamOAuthFixture>>
    app: Awaited<ReturnType<typeof workspaceInstallation>>
    workspace: string
  }
}>({
  mcp: async ({ installation, page }, use) => {
    await using cleanup = new AsyncDisposableStack()
    const provider = await upstreamOAuthFixture(true, 'https://custom.example.test')
    cleanup.defer(() => provider.close())
    const app = await workspaceInstallation(installation, provider)
    cleanup.defer(() => app.close())
    const workspace = await app.claim(page)

    await use({ provider, app, workspace })
  },
})

function oauthSettings(endpoint: string, protocolVersion = '2025-11-25') {
  return {
    name: 'Custom tools',
    providerName: 'MCP server',
    endpoint,
    protocolVersion,
    network: 'public',
    allowPlaintextCredentials: false,
    credential: { type: 'oauth' },
  }
}

async function confirmConnection(page: Page) {
  await page.getByRole('button', { name: 'Confirm Connection' }).click()
  await expect(page.getByText('Connected with OAuth')).toBeVisible()
}

test('a custom MCP Connection discovers OAuth, registers at sign-in and keeps the grant across restart', async ({
  installation,
  page,
  mcp: { app, provider, workspace },
}) => {
  await page.goto(`${installation.url}${workspace}/connections/new/mcp`)
  await page.getByLabel('Connection name', { exact: true }).fill('Custom tools')
  await page.getByLabel('Server URL').fill(provider.resource.endpoint)
  const oauth = page.getByRole('radio', { name: 'Sign in with OAuth' })
  await expect(oauth).toBeVisible()
  await oauth.check()
  await expect(page.getByLabel('Header value or token')).toHaveCount(0)
  await page.screenshot({
    path: test.info().outputPath('custom-oauth-form.png'),
    animations: 'disabled',
  })
  await page.getByRole('button', { name: 'Save Connection' }).click()
  await expect(page.getByRole('button', { name: 'Sign in with provider' })).toBeVisible()
  await expect(page.getByText(`${provider.origin}/authorize`, { exact: true })).toBeVisible()
  await expect(page.getByText('None (public client)', { exact: true })).toBeVisible()
  const callback = await page.getByText(/\/upstream\/oauth\/callback\//).textContent()
  await expect(page.getByLabel('OAuth client ID')).toHaveCount(0)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByRole('button', { name: 'Sign in with provider' })).toBeInViewport()
  const width = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(width).toBeLessThanOrEqual(390)
  await page.screenshot({
    path: test.info().outputPath('custom-oauth-mobile.png'),
    animations: 'disabled',
  })
  const id = new URL(page.url()).pathname.split('/').at(-2)

  if (!id) {
    throw new Error('Expected the saved Connection ID.')
  }

  const registrations = () => provider.traffic.filter(({ path }) => path === '/register')
  expect(registrations()).toHaveLength(0)
  expect(provider.traffic.every(({ authorization, cookie }) => !authorization && !cookie)).toBe(
    true,
  )

  provider.controls.expiresIn = 60
  await consentWorkspaceOAuth(page, provider)
  expect(callback).toBe(`${installation.url}${provider.callbacks[0]?.pathname}`)
  expect(registrations()).toHaveLength(1)
  expect(JSON.parse(registrations()[0]?.rawBody ?? '{}')).toMatchObject({
    token_endpoint_auth_method: 'none',
    scope: 'read',
    redirect_uris: [callback],
  })
  const exchange = provider.traffic.find(({ path }) => path === '/token')
  expect(exchange?.body.get('resource')).toBe(provider.resource.endpoint)
  expect(exchange?.body.get('client_id')).toMatch(/^registered-client-/)
  await confirmConnection(page)

  await app.restart()
  await installation.advanceClock(60_000)
  const tools = await app.probe(page, workspace, id)
  expect(tools).toContainEqual(expect.objectContaining({ name: 'search' }))
  const refresh = provider.traffic.find(({ body }) => body.get('grant_type') === 'refresh_token')
  expect(refresh?.body.get('client_id')).toBe(exchange?.body.get('client_id'))
  expect(refresh?.body.get('resource')).toBe(provider.resource.endpoint)
  expect(provider.resource.calls.at(-1)?.authorization).toBe(
    'Bearer access-private-rotated-secret-canary',
  )
  expect(registrations()).toHaveLength(1)
  expect(JSON.stringify(app.output())).not.toContain('secret-canary')
})

test('Settings switches a custom MCP Connection to OAuth and discards grants on endpoint changes', async ({
  installation,
  page,
  mcp: { app, provider, workspace },
}) => {
  const id = await app.connect(page, workspace, 'Existing server', provider.resource.endpoint)
  const url = `${installation.url}${workspace}/connections/${id}`
  const api = `${installation.url}/api${workspace}/connections/${id}`
  const headers = { Origin: installation.url, 'X-Patchbay-Request': '1' }
  await page.goto(`${url}/settings`)
  const oauth = page.getByRole('radio', { name: 'Sign in with OAuth' })
  await oauth.check()
  await expect(page.getByLabel('Credential secret')).toHaveCount(0)
  const save = page.getByRole('button', { name: 'Save Connection' })
  provider.controls.registrationMode = 'unsupported'
  await save.click()
  await expect(page.getByRole('alert')).toContainText('dynamic registration')
  await expect(oauth).toBeChecked()
  const original = await page.request.get(api)
  const saved: unknown = await original.json()
  expect(saved).toMatchObject({
    revision: 1,
    credential: { type: 'bearer', configured: true },
  })

  provider.controls.registrationMode = 'normal'
  await save.click()
  await expect(page).toHaveURL(`${url}/authentication`)
  expect(provider.traffic.every(({ authorization }) => !authorization)).toBe(true)
  await consentWorkspaceOAuth(page, provider)
  await confirmConnection(page)
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await expect(oauth).toBeChecked()
  await page.getByLabel('Connection name', { exact: true }).fill('Renamed server')
  await save.click()
  await expect(page).toHaveURL(url)
  await app.probe(page, workspace, id)
  expect(provider.resource.calls.at(-1)?.authorization).toBe('Bearer access-private-secret-canary')

  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  const newEndpoint = 'https://mcp.notion.com/mcp'
  provider.controls.resource = newEndpoint
  await page.getByLabel('MCP endpoint').fill(newEndpoint)
  await save.click()
  await expect(page).toHaveURL(`${url}/authentication`)
  await expect(page.getByRole('button', { name: 'Sign in with provider' })).toBeVisible()
  const pending = await page.request.get(api)
  const updated: unknown = await pending.json()
  expect(updated).toMatchObject({
    endpoint: newEndpoint,
    credential: { type: 'oauth', status: 'reauth-required', configured: false },
  })
  const blocked = await page.request.post(`${api}/probe`, { headers })
  expect(blocked.ok()).toBe(false)
  expect(provider.traffic.filter(({ path }) => path === '/register')).toHaveLength(1)

  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByRole('radio', { name: 'No authentication' }).check()
  await save.click()
  await expect(page).toHaveURL(url)
  await app.probe(page, workspace, id)
  expect(provider.resource.calls.at(-1)?.authorization).toBeUndefined()
})

test('custom MCP OAuth follows the Bearer challenge and requests only the challenged scope', async ({
  installation,
  page,
  mcp: { provider, workspace },
}) => {
  provider.controls.challenge = [
    'Basic realm="One, two"',
    `Bearer resource_metadata="${provider.origin}/challenged-resource", scope="mcp:use"`,
    'DPoP scope="other"',
  ].join(', ')
  provider.controls.resource = provider.origin
  provider.controls.scope = 'mcp:use'
  provider.controls.iss = false

  const response = await page.request.post(`${installation.url}/api${workspace}/connections`, {
    headers: { Origin: installation.url, 'X-Patchbay-Request': '1' },
    data: oauthSettings(provider.origin),
  })
  const message = await response.text()
  expect(response.status(), message).toBe(201)
  const body: unknown = await response.json()
  const { id } = connectionIdSchema.strip().parse(body)
  await page.goto(`${installation.url}${workspace}/connections/${id}/authentication`)
  await expect(page.getByText('mcp:use', { exact: true })).toBeVisible()
  await consentWorkspaceOAuth(page, provider)
  const requests = provider.traffic.map(({ path }) => path)
  expect(requests).toContain('/challenged-resource')
  expect(requests).not.toContain('/resource-metadata')
  const requested = provider.traffic.find(({ path }) => path === '/authorize')
  const parameters = new URL(requested?.url ?? '').searchParams
  expect(parameters.get('scope')).toBe('mcp:use')
  expect(parameters.get('resource')).toBe(provider.origin)
  await confirmConnection(page)
})

test('custom MCP discovery requires Workspace management and rejects untrusted or changed OAuth settings', async ({
  installation,
  page,
  browser,
  mcp: { app, provider },
}) => {
  const member = await browser.newPage()
  try {
    const workspace = await createSharedWorkspace(page, 'Shared tools')
    await app.invite(page, member, workspace, friend, 'Workspace Member')
    const collection = `${installation.url}/api${workspace}/connections`
    const headers = { Origin: installation.url, 'X-Patchbay-Request': '1' }
    const data = oauthSettings(provider.resource.endpoint, '2026-07-28')
    const create = () => page.request.post(collection, { headers, data })
    const forbidden = await member.request.post(collection, { headers, data })
    expect(forbidden.ok()).toBe(false)
    expect(provider.traffic).toHaveLength(0)
    provider.controls.challenge = 'Bearer resource_metadata="https://127.0.0.1/private"'
    const denied = await create()
    const deniedBody: unknown = await denied.json()
    expect(deniedBody).toMatchObject({ error: { code: 'TARGET_DENIED' } })
    expect(provider.traffic.map(({ path }) => path)).toEqual(['/mcp'])

    provider.controls.challenge = `DPoP resource_metadata="${provider.origin}/challenged-resource"`
    const unsupported = await create()
    expect(unsupported.status()).toBe(400)
    expect(provider.traffic.some(({ path }) => path === '/challenged-resource')).toBe(false)

    provider.controls.challenge = ''
    provider.controls.resource = provider.origin
    const broader = await create()
    expect(broader.status()).toBe(400)
    provider.controls.resource = ''
    provider.controls.metadataMode = 'issuer'
    const mismatch = await create()
    expect(mismatch.status()).toBe(400)
    provider.controls.metadataMode = 'redirect'
    const redirect = await create()
    expect(redirect.ok()).toBe(false)
    expect(provider.traffic.some(({ path }) => path === '/forbidden-metadata-target')).toBe(false)
    provider.controls.metadataMode = 'normal'
    provider.controls.tokenEndpoint = 'https://127.0.0.1/token'
    const privateToken = await create()
    const privateBody: unknown = await privateToken.json()
    expect(privateBody).toMatchObject({ error: { code: 'TARGET_DENIED' } })
    provider.controls.tokenEndpoint = ''
    const created = await create()
    const message = await created.text()
    expect(created.status(), message).toBe(201)
    const body: unknown = await created.json()
    const { id } = connectionIdSchema.strip().parse(body)
    const start = () => {
      return page.request.post(`${collection}/${id}/oauth/start`, {
        headers,
        data: { revision: 1 },
      })
    }
    provider.controls.tokenEndpoint = `${provider.origin}/different-token`
    const changed = await start()
    expect(changed.ok()).toBe(false)
    expect(provider.traffic.some(({ path }) => path === '/register')).toBe(false)

    provider.controls.tokenEndpoint = ''
    provider.controls.iss = false
    const downgraded = await start()
    expect(downgraded.ok()).toBe(false)
    expect(provider.traffic.some(({ path }) => path === '/register')).toBe(false)

    provider.controls.iss = true
    provider.controls.registrationMode = 'denied'
    const rejected = await start()
    const rejection = await rejected.text()
    expect(rejection).not.toContain('registration-secret-canary')
    expect(rejection).toContain('dynamic client registration')
    expect(provider.traffic.filter(({ path }) => path === '/register')).toHaveLength(1)
    expect(provider.traffic.some(({ path }) => path === '/token')).toBe(false)
  } finally {
    await member.close()
  }
})

test('custom MCP uses root metadata and respects an issuer with no scopes or refresh grant', async ({
  installation,
  page,
  mcp: { provider, workspace },
}) => {
  provider.controls.metadataMode = 'root'
  provider.controls.metadataProtocol = '2025-11-25'
  provider.controls.supportsRefresh = false
  provider.controls.omitInitialRefresh = true
  provider.controls.omitScope = true
  await page.goto(`${installation.url}${workspace}/connections/new/mcp`)
  await page.getByLabel('Connection name', { exact: true }).fill('Root metadata')
  await page.getByLabel('Server URL').fill(provider.resource.endpoint)
  await page.getByRole('radio', { name: 'Sign in with OAuth' }).check()
  await page.getByRole('button', { name: 'Save Connection' }).click()
  await expect(page.getByText('Provider defaults', { exact: true })).toBeVisible()
  await consentWorkspaceOAuth(page, provider)
  const requests = provider.traffic.map(({ path }) => path)
  expect(requests.filter((path) => path === '/root-resource')).toHaveLength(2)
  const registration = provider.traffic.find(({ path }) => path === '/register')
  const metadata: unknown = JSON.parse(registration?.rawBody ?? '{}')
  expect(metadata).not.toHaveProperty('scope')
  expect(metadata).toHaveProperty('grant_types', ['authorization_code'])
  const requested = provider.traffic.find(({ path }) => path === '/authorize')
  expect(new URL(requested?.url ?? '').searchParams.has('scope')).toBe(false)
  await confirmConnection(page)
})
