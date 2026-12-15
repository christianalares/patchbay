import { bundledOAuthStatusSchema, connectionIdSchema, failureSchema } from '@patchbay/contracts'
import { expect } from './installation.js'
import {
  connectMcp,
  delegate,
  findTool,
  personalClient,
  selectConsentTool,
} from './personal-mcp-fixture.js'
import { postgresTest } from './postgres-installation.js'
import { consentWorkspaceOAuth, upstreamOAuthFixture } from './upstream-oauth.js'
import { workspaceInstallation } from './workspace-installation.js'
import { visitWorkspaceAppSetup } from './workspace-navigation.js'

postgresTest(
  'hosted Calendar signs in with the deployment app and grants only its supported reads',
  async ({ installation, page }) => {
    await using cleanup = new AsyncDisposableStack()
    const google = await upstreamOAuthFixture(true, 'https://accounts.google.com')
    cleanup.defer(() => google.close())
    const app = await workspaceInstallation(installation)
    cleanup.defer(() => app.close())
    const workspace = await app.claim(page)
    await app.stop()

    const endpoint = 'https://calendarmcp.googleapis.com/mcp/v1self'
    const scopes = [
      'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
      'https://www.googleapis.com/auth/calendar.events.readonly',
    ].join(' ')
    google.controls.authorizationPath = '/o/oauth2/v2/auth'
    google.controls.tokenEndpoint = 'https://oauth2.googleapis.com/token'
    google.controls.resource = endpoint
    google.controls.resourceIssuer = 'https://accounts.google.com/'
    google.controls.registrationMode = 'unsupported'
    google.controls.scope = scopes
    google.controls.expiresIn = 60
    google.resource.controls.tools = [
      { name: 'list_calendars', inputSchema: { type: 'object', properties: {} } },
      { name: 'create_event', inputSchema: { type: 'object', properties: {} } },
    ]

    const clientId = 'patchbay-calendar-fixture.apps.googleusercontent.com'
    const clientSecret = 'patchbay-calendar-client-secret-canary'
    const deployment = {
      PATCHBAY_TEST_GOOGLE_ORIGIN: google.transportOrigin,
      PATCHBAY_GOOGLE_CLIENT_ID: clientId,
      PATCHBAY_GOOGLE_CLIENT_SECRET: clientSecret,
    }
    let server = app.launch([], undefined, undefined, deployment)
    cleanup.defer(async () => {
      await server.stop()
    })
    await server.ready()
    await visitWorkspaceAppSetup(page, `${installation.url}${workspace}`, 'Calendar')
    await page.getByRole('button', { name: 'Set up OAuth' }).click()
    await expect(page.getByRole('button', { name: 'Connect Google', exact: true })).toBeVisible()
    await expect(page.getByLabel('OAuth client ID')).toHaveCount(0)
    await expect(page.getByLabel('OAuth client secret')).toHaveCount(0)
    const authPage = new URL(page.url()).pathname
    const { id } = connectionIdSchema.parse({ id: authPage.split('/').at(-2) })
    const authApi = `${installation.url}/api${authPage.replace(/\/authentication$/, '/oauth')}`
    const status = await page.request.get(authApi)
    expect(status.ok()).toBe(true)
    const statusText = await status.text()
    expect(statusText).not.toContain(clientSecret)
    const { revision } = bundledOAuthStatusSchema.parse(JSON.parse(statusText))
    const headers = { Origin: installation.url, 'X-Patchbay-Request': '1' }
    const manual = await page.request.post(`${authApi}/start`, {
      headers,
      data: { revision, clientId: 'provided-by-workspace', clientSecret: 'other-secret' },
    })
    const rejectedManual = await manual.json()
    expect(failureSchema.parse(rejectedManual).error.code).toBe('INPUT_INVALID')
    expect(google.traffic).toHaveLength(0)

    google.controls.scope = `${scopes} https://www.googleapis.com/auth/calendar.events`
    await consentWorkspaceOAuth(page, google, async (callback) => {
      const wrongCallback = await page.request.post(
        `${installation.url}/api/upstream/oauth/callback/slack/complete`,
        { headers, data: { query: callback.search } },
      )
      const rejectedCallback = await wrongCallback.json()
      expect(failureSchema.parse(rejectedCallback).error.code).toBe(
        'UPSTREAM_OAUTH_CALLBACK_FAILED',
      )
    })
    await expect(page.getByRole('alert')).toContainText('Google returned different permissions')
    await expect(page.getByRole('button', { name: 'Confirm Connection' })).toBeDisabled()
    await page.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByRole('button', { name: 'Connect Google', exact: true })).toBeVisible()
    google.controls.scope = scopes
    await consentWorkspaceOAuth(page, google)
    const authorization = google.traffic.find(({ path }) => path === '/o/oauth2/v2/auth')
    const authorizationUrl = new URL(authorization?.url ?? '')
    expect(authorizationUrl.searchParams.get('scope')).toBe(scopes)
    expect(authorizationUrl.searchParams.get('access_type')).toBe('offline')
    expect(authorizationUrl.searchParams.get('include_granted_scopes')).toBe('false')
    expect(authorizationUrl.searchParams.get('client_id')).toBe(clientId)
    expect(authorizationUrl.searchParams.get('resource')).toBe(endpoint)
    expect(authorizationUrl.href).not.toContain(clientSecret)
    expect(google.callbacks[0]?.origin).toBe(installation.url)
    expect(google.callbacks[0]?.pathname).toBe('/api/upstream/oauth/callback/google')
    const tokenRequest = google.traffic.find(({ path }) => path === '/token')
    expect(tokenRequest?.body.get('client_id')).toBe(clientId)
    expect(tokenRequest?.body.get('client_secret')).toBe(clientSecret)
    expect(tokenRequest?.body.get('resource')).toBe(endpoint)
    expect(google.traffic.some(({ path }) => path === '/register')).toBe(false)
    await page.getByRole('button', { name: 'Confirm Connection' }).click()
    await expect(page.getByText('Connected with OAuth')).toBeVisible()

    await server.stop()
    const rotatedSecret = 'rotated-calendar-client-secret-canary'
    server = app.launch([], undefined, undefined, {
      ...deployment,
      PATCHBAY_GOOGLE_CLIENT_SECRET: rotatedSecret,
    })
    await server.ready()
    await installation.advanceClock(60_000)
    const observed = await app.probe(page, workspace, id)
    expect(observed.map(({ name }) => name)).toEqual(['list_calendars'])
    const refresh = google.traffic.find(({ body }) => body.get('grant_type') === 'refresh_token')
    expect(refresh?.body.get('client_secret')).toBe(rotatedSecret)
    expect(refresh?.body.get('resource')).toBe(endpoint)

    const client = await personalClient(installation.url, 'Calendar client')
    cleanup.defer(() => client.close())
    const tokens = await delegate(page, client, app.resource, false, async () => {
      await selectConsentTool(page, 'Calendar', 'list_calendars')
    })
    const mcp = await connectMcp(app.resource, tokens.access_token)
    cleanup.defer(() => mcp.close())
    const target = await findTool(mcp, id, 'list_calendars')
    const result = await mcp.callTool({
      name: 'patchbay.call',
      arguments: { ...target, arguments: {} },
    })
    expect(result.isError).not.toBe(true)
    expect(google.resource.calls.at(-1)).toMatchObject({
      method: 'tools/call',
      authorization: 'Bearer access-private-rotated-secret-canary',
    })
    const serverOutput = await server.output()
    const output = JSON.stringify(serverOutput)
    expect(output).not.toContain(clientSecret)
    expect(output).not.toContain(rotatedSecret)
  },
)
