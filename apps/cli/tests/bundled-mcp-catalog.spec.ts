import { connectionIdSchema } from '@patchbay/contracts'
import { expect } from './installation.js'
import {
  connectMcp,
  delegate,
  findTool,
  personalClient,
  selectConsentTool,
} from './personal-mcp-fixture.js'
import { postgresTest } from './postgres-installation.js'
import { startWorkspaceOAuth, upstreamOAuthFixture } from './upstream-oauth.js'
import { workspaceInstallation } from './workspace-installation.js'
import { visitWorkspaceAppSetup } from './workspace-navigation.js'

postgresTest(
  'bundled Airtable, PostHog and Stripe offer provider sign-in and token setup',
  async ({ installation, page }) => {
    await using cleanup = new AsyncDisposableStack()
    const provider = await upstreamOAuthFixture(true, 'https://airtable.com')
    cleanup.defer(() => provider.close())
    const app = await workspaceInstallation(installation)
    cleanup.defer(() => app.close())
    const workspace = await app.claim(page)
    await app.stop()

    const airtableResource = 'https://mcp.airtable.com'
    const scopes = 'data.records:read schema.bases:read'
    provider.controls.issuer = 'https://airtable.com/oauth2/v1'
    provider.controls.resourceIssuer = provider.controls.issuer
    provider.controls.authorizationPath = '/oauth2/v1/authorize'
    provider.controls.tokenEndpoint = 'https://airtable.com/oauth2/v1/token'
    provider.controls.registrationEndpoint = 'https://airtable.com/oauth2/v1/register'
    provider.controls.resource = airtableResource
    provider.controls.scope = scopes
    provider.controls.iss = false
    provider.resource.controls.tools = [
      { name: 'list_records', inputSchema: { type: 'object', properties: {} } },
    ]
    const server = app.launch([], undefined, undefined, {
      PATCHBAY_TEST_AIRTABLE_ORIGIN: provider.transportOrigin,
    })
    cleanup.defer(async () => {
      await server.stop()
    })
    await server.ready()
    const work = `${installation.url}${workspace}`
    for (const [name, endpoint] of [
      ['Airtable', `${airtableResource}/mcp`],
      ['PostHog', 'https://mcp.posthog.com/mcp'],
      ['Stripe', 'https://mcp.stripe.com/'],
    ] as const) {
      await visitWorkspaceAppSetup(page, work, name)
      await expect(page.getByRole('button', { name: 'Set up OAuth' })).toBeVisible()
      await page.getByRole('link', { name: 'Use an API token' }).click()
      await expect(page.getByLabel('Server URL')).toHaveValue(endpoint)
    }

    const path = await startWorkspaceOAuth(page, work, 'Airtable', 'Airtable', provider)
    const { id } = connectionIdSchema.parse({ id: path.split('/').at(-1) })
    const registration = provider.traffic.find(({ path }) => path === '/register')
    expect(JSON.parse(registration?.rawBody ?? '{}')).toMatchObject({
      token_endpoint_auth_method: 'none',
      scope: scopes,
    })
    const exchange = provider.traffic.find(({ path }) => path === '/token')
    expect(exchange?.body.get('resource')).toBe(airtableResource)
    await page.getByRole('button', { name: 'Confirm Connection' }).click()
    await expect(page.getByText('Connected with OAuth')).toBeVisible()
    await app.probe(page, workspace, id)

    const client = await personalClient(installation.url, 'Airtable client')
    cleanup.defer(() => client.close())
    const tokens = await delegate(page, client, app.resource, false, async () => {
      await selectConsentTool(page, 'Airtable', 'list_records')
    })
    const mcp = await connectMcp(app.resource, tokens.access_token)
    cleanup.defer(() => mcp.close())
    const target = await findTool(mcp, id, 'list_records')
    const result = await mcp.callTool({
      name: 'patchbay.call',
      arguments: { ...target, arguments: {} },
    })
    expect(result.isError).not.toBe(true)
    expect(provider.resource.calls.at(-1)).toMatchObject({
      method: 'tools/call',
      authorization: 'Bearer access-private-secret-canary',
    })
  },
)
