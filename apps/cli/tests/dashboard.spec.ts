import { consumerInstallation } from './consumer-installation.js'
import { expect, test } from './installation.js'
import { upstreamFixture } from './upstream.js'

test('Owner pages copy the advertised consumer resource when the dashboard uses another origin', async ({
  installation,
  page,
}) => {
  const { identifier, password, login, browserHeaders } = await import('./management.js')
  const consumerOrigin = 'https://consumer.example.test'
  const setup = await installation.setupOwner(identifier, password)
  expect(setup.code).toBe(0)
  const server = installation.serve(['--origin', consumerOrigin])
  await server.ready()
  try {
    const cookie = await login(installation.url)
    const created = await fetch(`${installation.url}/api/management/v1/access-groups`, {
      method: 'POST',
      headers: browserHeaders(installation.url, cookie),
      body: JSON.stringify({ name: 'Remote clients' }),
    })
    expect(created.status).toBe(200)
    const group = await created.json()
    await page.context().addCookies(
      cookie.split('; ').map((pair) => {
        const at = pair.indexOf('=')

        return {
          name: pair.slice(0, at),
          value: pair.slice(at + 1),
          url: installation.url,
        }
      }),
    )
    await page.goto(`${installation.url}/access-groups/${group.id}`)
    const resource = `${consumerOrigin}/mcp/${group.id}`
    await expect(page.getByText(resource, { exact: true })).toBeVisible()
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], {
      origin: installation.url,
    })
    await page.getByRole('button', { name: 'Copy MCP URL', exact: true }).click()
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(resource)
  } finally {
    await server.stop()
  }
})

test('a connection draft survives background failure and recovery without adopting a newer revision', async ({
  installation,
  page,
}) => {
  const app = await consumerInstallation(installation)
  const upstream = await upstreamFixture()
  try {
    const settings = {
      name: 'Initial account',
      providerName: 'Fixture',
      endpoint: upstream.endpoint,
      network: 'internal',
      allowPlaintextCredentials: true,
      protocolVersion: '2025-11-25',
      credential: { type: 'bearer', secret: 'draft-token-canary' },
    }
    const created = await fetch(`${installation.url}/api/management/v1/connections`, {
      method: 'POST',
      headers: app.headers,
      body: JSON.stringify(settings),
    })
    expect(created.status).toBe(200)
    const connection = await created.json()
    await page.context().addCookies(
      app.cookie.split('; ').map((pair) => {
        const at = pair.indexOf('=')

        return {
          name: pair.slice(0, at),
          value: pair.slice(at + 1),
          url: installation.url,
        }
      }),
    )
    await page.goto(`${installation.url}/connections/${connection.id}/settings`)
    const name = page.getByLabel('Connection name', { exact: true })
    await name.fill('Retained draft')
    let failures = 0
    await page.route('**/_serverFn/**', (route) => {
      if (
        route.request().method() === 'GET' &&
        decodeURIComponent(route.request().url()).includes(connection.id)
      ) {
        failures++

        return route.abort('failed')
      }

      return route.continue()
    })
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
    await expect.poll(() => failures).toBeGreaterThan(0)
    await expect(name).toHaveValue('Retained draft')
    await page.unroute('**/_serverFn/**')
    const changed = await fetch(
      `${installation.url}/api/management/v1/connections/${connection.id}`,
      {
        method: 'PATCH',
        headers: app.headers,
        body: JSON.stringify({
          ...settings,
          name: 'Concurrent account',
          revision: connection.revision,
        }),
      },
    )
    expect(changed.status).toBe(200)
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
    await expect(page.getByText('Concurrent account', { exact: true })).toBeVisible()
    await expect(name).toHaveValue('Retained draft')
    await page.getByRole('button', { name: 'Save Connection', exact: true }).click()
    await expect(page.getByRole('alert')).toContainText('changed')
    await expect(name).toHaveValue('Retained draft')
    const retained = await fetch(
      `${installation.url}/api/management/v1/connections/${connection.id}`,
      { headers: app.headers },
    )
    expect((await retained.json()).name).toBe('Concurrent account')
  } finally {
    await app.server.stop()
    await upstream.close()
  }
})

test('connection pages support direct links, reload and browser history without overlays', async ({
  installation,
  page,
}, testInfo) => {
  const app = await consumerInstallation(installation)
  const upstream = await upstreamFixture()
  try {
    upstream.controls.scopedTools = {
      'Bearer page-token-canary': [{ name: 'search', inputSchema: { type: 'object' } }],
      'Bearer page-books-canary': [{ name: 'create_record', inputSchema: { type: 'object' } }],
    }

    const created = await fetch(`${installation.url}/api/management/v1/connections`, {
      method: 'POST',
      headers: app.headers,
      body: JSON.stringify({
        name: 'Bank Data',
        providerName: 'MCP server',
        endpoint: upstream.endpoint,
        network: 'internal',
        allowPlaintextCredentials: true,
        protocolVersion: '2025-11-25',
        credential: { type: 'bearer', secret: 'page-token-canary' },
      }),
    })
    expect(created.status).toBe(200)
    const connection = await created.json()
    const scope = await fetch(
      `${installation.url}/api/management/v1/connections/${connection.id}/credential-scopes`,
      {
        method: 'POST',
        headers: app.headers,
        body: JSON.stringify({
          revision: connection.revision,
          label: 'Bookkeeping',
          sourceIdentity: 'Personal Bank Data',
          confirmSameSource: true,
          credential: { type: 'bearer', secret: 'page-books-canary' },
        }),
      },
    )
    expect(scope.status).toBe(200)

    await page.context().addCookies(
      app.cookie.split('; ').map((pair) => {
        const at = pair.indexOf('=')

        return {
          name: pair.slice(0, at),
          value: pair.slice(at + 1),
          url: installation.url,
        }
      }),
    )
    await page.goto(`${installation.url}/connections`)
    await page.setViewportSize({ width: 1920, height: 480 })
    const header = page.getByRole('banner')
    const toggle = header.getByRole('button', { name: 'Toggle Sidebar' })
    await expect(header.getByRole('navigation', { name: 'breadcrumb' })).toHaveText('Connections')
    await expect(toggle).toBeVisible()
    await page.screenshot({
      path: testInfo.outputPath('connections-before.png'),
    })
    await page.getByRole('link', { name: 'Inspect Bank Data', exact: true }).click()
    await expect(page).toHaveURL(`${installation.url}/connections/${connection.id}`)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    const breadcrumb = page.getByRole('navigation', { name: 'breadcrumb', exact: true })
    await expect(breadcrumb.getByRole('link', { name: 'Connections' })).toHaveAttribute(
      'href',
      '/connections',
    )
    await expect(breadcrumb.locator('[aria-current="page"]')).toHaveText('Bank Data')
    const headerInset = await toggle.evaluate(
      (button) =>
        button.getBoundingClientRect().left -
        (button.closest('header')?.getBoundingClientRect().left ?? 0),
    )
    expect(headerInset).toBeLessThan(24)
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
    expect((await header.boundingBox())?.y).toBe(0)
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.getByRole('link', { name: 'Tools', exact: true }).click()
    await expect(page).toHaveURL(`${installation.url}/connections/${connection.id}/tools`)
    await page.getByRole('button', { name: 'Refresh tools', exact: true }).click()
    await expect(page.getByRole('status')).toContainText('Tools refreshed')
    await page.reload()
    await expect(page.getByText('search', { exact: true })).toBeVisible()
    await expect(page.getByText('Last observed tools', { exact: true })).toBeVisible()
    await expect(page.getByText('Uses Bookkeeping', { exact: true })).toBeVisible()
    await page.screenshot({
      path: '/tmp/patchbay-45-tools-desktop.png',
      fullPage: true,
    })
    await page.getByRole('link', { name: 'Authentication', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Credentials', exact: true })).toBeVisible()
    await page.screenshot({
      path: '/tmp/patchbay-45-authentication-desktop.png',
      fullPage: true,
    })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.screenshot({
      path: '/tmp/patchbay-45-authentication-mobile.png',
      fullPage: true,
    })
    await page.goBack()
    await expect(page).toHaveURL(`${installation.url}/connections/${connection.id}/tools`)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await page.setViewportSize({ width: 390, height: 844 })
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true)
  } finally {
    await app.server.stop()
    await upstream.close()
  }
})

test('simplified dashboard adds an MCP header, retains failed input, and replaces its token', async ({
  installation,
  page,
}, testInfo) => {
  const app = await consumerInstallation(installation)
  const upstream = await upstreamFixture()
  try {
    await page.context().addCookies(
      app.cookie.split('; ').map((pair) => {
        const at = pair.indexOf('=')

        return {
          name: pair.slice(0, at),
          value: pair.slice(at + 1),
          url: installation.url,
        }
      }),
    )
    await page.goto(`${installation.url}/catalog`)
    await expect(page).toHaveURL(`${installation.url}/connections`)
    await expect(page.getByRole('link', { name: 'Provider Catalog' })).toHaveCount(0)
    await page.getByRole('link', { name: 'Add Connection', exact: true }).click()
    for (const name of ['Notion', 'Gmail', 'Calendar']) {
      await expect(page.getByRole('link', { name: new RegExp(`^${name}`) })).toBeVisible()
    }
    await expect(page.getByRole('button', { name: 'Configure source' })).toHaveCount(0)
    await page.screenshot({
      path: testInfo.outputPath('add-connection-desktop.png'),
    })
    await page.getByRole('link', { name: /^Add MCP server/ }).click()
    await page.getByLabel('Connection name', { exact: true }).fill('Memories')
    await page.getByLabel('Server URL', { exact: true }).fill(upstream.endpoint)
    await expect(page.getByLabel('Protocol revision', { exact: true })).toBeHidden()
    await page.getByRole('radio', { name: 'HTTP header', exact: true }).click()
    await page.getByLabel('Header name', { exact: true }).fill('X-Account-Key')
    await page.getByLabel('Header value or token', { exact: true }).fill('first-dashboard-key')
    const httpConsent = page.getByRole('checkbox', {
      name: 'Allow sending this token over unencrypted HTTP',
      exact: true,
    })
    await expect(httpConsent).toHaveCount(0)
    await page.getByRole('button', { name: 'Save Connection', exact: true }).click()
    await expect(page.getByRole('alert')).toContainText('Public access')
    await expect(page.getByLabel('Header value or token', { exact: true })).toHaveValue(
      'first-dashboard-key',
    )
    const advancedSettings = page.getByRole('button', { name: 'Advanced settings', exact: true })
    await expect(advancedSettings).toHaveAttribute('aria-expanded', 'false')
    await advancedSettings.press('Enter')
    await expect(advancedSettings).toHaveAttribute('aria-expanded', 'true')
    await page.getByLabel('Network access', { exact: true }).click()
    await page.getByRole('option', { name: 'Internal target', exact: true }).click()
    await advancedSettings.press('Space')
    await expect(page.getByLabel('Network access', { exact: true })).toBeHidden()
    await advancedSettings.press('Space')
    await expect(page.getByLabel('Network access', { exact: true })).toContainText(
      'Internal target',
    )
    await expect(httpConsent).toBeVisible()
    await expect(httpConsent).not.toBeChecked()
    await page.getByRole('button', { name: 'Save Connection', exact: true }).click()
    await expect(page.getByRole('alert')).toContainText('HTTPS')
    expect(upstream.calls).toHaveLength(0)
    await httpConsent.check()
    await page.getByRole('button', { name: 'Save Connection', exact: true }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Refresh tools', exact: true }).click()
    await expect(page.getByRole('status')).toContainText('Tools refreshed')
    expect(
      upstream.calls.filter((call) => call.method === 'tools/list').map((call) => call.apiKey),
    ).toEqual(['first-dashboard-key'])
    await page.getByRole('link', { name: 'Authentication', exact: true }).click()
    await page.getByRole('link', { name: 'Update token', exact: true }).click()
    await page.getByLabel('New token', { exact: true }).fill('replacement-dashboard-key')
    await page.getByRole('button', { name: 'Save Connection', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Refresh tools', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Refresh tools', exact: true }).click()
    await expect(page.getByRole('status')).toContainText('Tools refreshed')
    expect(
      upstream.calls.filter((call) => call.method === 'tools/list').map((call) => call.apiKey),
    ).toEqual(['first-dashboard-key', 'replacement-dashboard-key'])
    await expect(page.getByRole('main')).not.toContainText('replacement-dashboard-key')
    await page.keyboard.press('Escape')
    const group = await app.group('Admin')
    await page.getByRole('link', { name: 'Access Groups', exact: true }).click()
    await page.getByRole('link', { name: 'Inspect Admin', exact: true }).click()
    await page.getByLabel('Add a connection', { exact: true }).click()
    await page.getByRole('option', { name: 'Memories · MCP server', exact: true }).click()
    await page.getByRole('button', { name: 'Grant All tools', exact: true }).click()
    await expect(
      page.getByRole('button', { name: 'Remove Memories grant', exact: true }),
    ).toBeVisible()
    await expect(page.getByText(group.resource, { exact: true })).toBeVisible()
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], {
      origin: installation.url,
    })
    await page.getByRole('button', { name: 'Copy MCP URL', exact: true }).click()
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(group.resource)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.screenshot({
      path: '/tmp/patchbay-45-access-group-mobile.png',
      fullPage: true,
    })
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true)
  } finally {
    await app.server.stop()
    await upstream.close()
  }
})
