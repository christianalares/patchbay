import { bundledOAuthStatusSchema, connectionIdSchema, failureSchema } from '@patchbay/contracts'
import { expect } from './installation.js'
import {
  assertToolDenied,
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
    await visitWorkspaceAppSetup(page, `${installation.url}${workspace}`, 'Calendar')
    await page.getByRole('button', { name: 'Set up OAuth' }).click()
    await expect(page.getByLabel('OAuth client ID')).toBeVisible()
    const selfHostedSetup = page.url()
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
      {
        name: 'list_calendars',
        inputSchema: { type: 'object', properties: {} },
        outputSchema: {
          type: 'object',
          $defs: {
            Calendar: {
              type: 'object',
              required: ['id'],
              properties: {
                id: { type: 'string', 'x-google-identifier': true },
                access: {
                  type: 'string',
                  enum: ['reader'],
                  'x-google-enum-descriptions': ['Read calendar events.'],
                },
              },
            },
          },
          properties: {
            calendars: {
              type: 'array',
              items: {
                $ref: '#/$defs/Calendar',
                description: 'Subscribed calendar',
                readOnly: true,
              },
            },
          },
        },
      },
      { name: 'create_event', inputSchema: { type: 'object', properties: {} } },
    ]
    google.resource.controls.callResult = {
      resultType: 'complete',
      content: [{ type: 'text', text: 'Subscribed calendar' }],
      structuredContent: { calendars: [{ id: 'fixture-calendar', access: 'reader' }] },
    }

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
    await page.goto(selfHostedSetup)
    await expect(page.getByLabel('OAuth client ID')).toBeVisible()

    await visitWorkspaceAppSetup(page, `${installation.url}${workspace}`, 'Calendar')
    await page.getByLabel('Connection name', { exact: true }).fill('Hosted Calendar')
    await page.getByRole('button', { name: 'Set up OAuth' }).click()
    await expect(page.getByRole('button', { name: 'Connect Google', exact: true })).toBeVisible()
    let signInRequests = 0
    page.on('request', (request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/oauth/start')) {
        signInRequests += 1
      }
    })
    await page.getByRole('button', { name: 'Connect Google', exact: true }).click()
    const disclosure = page.getByRole('dialog', { name: 'How Patchbay uses Google data' })
    await expect(disclosure).toContainText('List Google calendars and find events')
    await expect(disclosure).toContainText('Patchbay returns Google tool results')
    await disclosure.getByRole('button', { name: 'Cancel' }).click()
    await expect(disclosure).toBeHidden()
    expect(signInRequests).toBe(0)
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
    await consentWorkspaceOAuth(page, google, {
      managedGoogle: true,
      beforeRedirect: async (callback) => {
        const wrongCallback = await page.request.post(
          `${installation.url}/api/upstream/oauth/callback/slack/complete`,
          { headers, data: { query: callback.search } },
        )
        const rejectedCallback = await wrongCallback.json()
        expect(failureSchema.parse(rejectedCallback).error.code).toBe(
          'UPSTREAM_OAUTH_CALLBACK_FAILED',
        )
      },
    })
    expect(signInRequests).toBe(1)
    await expect(page.getByRole('alert')).toContainText('Google returned different permissions')
    await expect(page.getByRole('button', { name: 'Confirm Connection' })).toBeDisabled()
    await page.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByRole('button', { name: 'Connect Google', exact: true })).toBeVisible()
    google.controls.scope = scopes
    await consentWorkspaceOAuth(page, google, { managedGoogle: true })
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
      await selectConsentTool(page, 'Hosted Calendar', 'list_calendars')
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
    const callCount = google.resource.calls.filter(({ method }) => method === 'tools/call').length
    google.resource.controls.callResult = { resultType: 'input_required', inputRequests: {} }
    await expect(
      mcp.callTool({ name: 'patchbay.call', arguments: { ...target, arguments: {} } }),
    ).rejects.toThrow('The upstream returned unsupported task or interaction control.')
    expect(google.resource.calls.filter(({ method }) => method === 'tools/call')).toHaveLength(
      callCount + 1,
    )
    const serverOutput = await server.output()
    const output = JSON.stringify(serverOutput)
    expect(output).not.toContain(clientSecret)
    expect(output).not.toContain(rotatedSecret)
  },
)

postgresTest(
  'hosted Google writes require an opt-in Google grant and a Client tool grant',
  async ({ installation, page }) => {
    postgresTest.setTimeout(90_000)
    await using cleanup = new AsyncDisposableStack()
    const google = await upstreamOAuthFixture(true, 'https://accounts.google.com')
    cleanup.defer(() => google.close())
    const app = await workspaceInstallation(installation)
    cleanup.defer(() => app.close())
    const workspace = await app.claim(page)
    await app.stop()

    const providers = [
      [
        'Calendar',
        'calendar',
        'calendar',
        ['calendar.calendarlist.readonly', 'calendar.events'],
        'list_calendars',
        'create_event',
      ],
      ['Gmail', 'gmail', 'gmail', ['gmail.modify'], 'get_message', 'unlabel_thread'],
      [
        'Google Drive',
        'google-drive',
        'drive',
        ['drive.readonly', 'drive.file'],
        'search_files',
        'create_file',
      ],
      ['Google Docs', 'google-docs', 'docs', ['documents'], 'read_doc', 'update_doc'],
      ['Google Sheets', 'google-sheets', 'sheets', ['spreadsheets'], 'get_values', 'update_values'],
      [
        'Google Slides',
        'google-slides',
        'slides',
        ['presentations'],
        'read_presentation',
        'update_presentation',
      ],
      ['Google Tasks', 'google-tasks', 'tasks', ['tasks'], 'list_tasks', 'create_task'],
      [
        'Google Chat',
        'google-chat',
        'chat',
        [
          'chat.spaces.readonly',
          'chat.memberships.readonly',
          'chat.messages.readonly',
          'chat.users.readstate',
          'chat.users.spacesettings',
        ],
        'search_messages',
        'mark_as_read',
      ],
    ] as const
    const enabled = providers.map(([, id]) => id).join(',')
    google.controls.authorizationPath = '/o/oauth2/v2/auth'
    google.controls.tokenEndpoint = 'https://oauth2.googleapis.com/token'
    google.controls.resourceIssuer = 'https://accounts.google.com/'
    google.controls.registrationMode = 'unsupported'
    google.resource.controls.scopedTools = Object.fromEntries(
      providers.map(([, , host, , read, write]) => {
        return [
          `Bearer access-${host}-secret-canary`,
          [read, write, 'unreviewed_write'].map((name) => {
            return { name, inputSchema: { type: 'object', properties: {} } }
          }),
        ]
      }),
    )
    const server = app.launch([], undefined, undefined, {
      PATCHBAY_TEST_GOOGLE_ORIGIN: google.transportOrigin,
      PATCHBAY_GOOGLE_CLIENT_ID: 'patchbay-calendar-fixture.apps.googleusercontent.com',
      PATCHBAY_GOOGLE_CLIENT_SECRET: 'patchbay-calendar-client-secret-canary',
      PATCHBAY_GOOGLE_PROVIDERS: enabled,
      PATCHBAY_GOOGLE_WRITE_PROVIDERS: enabled,
    })
    cleanup.defer(async () => {
      await server.stop()
    })
    await server.ready()

    const connections: Array<{ provider: string; host: string; write: string; id: string }> = []
    for (const [provider, , host, scopes, read, write] of providers) {
      const endpoint = `https://${host}mcp.googleapis.com/mcp/v1self`
      google.controls.resource = endpoint
      google.controls.scope = scopes
        .map((scope) => `https://www.googleapis.com/auth/${scope}`)
        .join(' ')
      google.controls.account = host

      await visitWorkspaceAppSetup(page, `${installation.url}${workspace}`, provider)
      await expect(page.getByRole('radio', { name: 'Read-only', exact: true })).toBeChecked()
      await page.getByRole('radio', { name: 'Read and write' }).click()
      await page.getByRole('button', { name: 'Set up OAuth' }).click()
      await consentWorkspaceOAuth(page, google, { managedGoogle: true })
      const auth = google.traffic.filter(({ path }) => path === '/o/oauth2/v2/auth').at(-1)
      const authorization = new URL(auth?.url ?? '')
      expect(authorization.searchParams.get('scope')).toBe(google.controls.scope)
      expect(authorization.searchParams.get('resource')).toBe(endpoint)
      const { id } = connectionIdSchema.parse({
        id: new URL(page.url()).pathname.split('/').at(-2),
      })
      await page.getByRole('button', { name: 'Confirm Connection' }).click()
      await expect(page.getByText('Connected with OAuth')).toBeVisible()
      const tools = await app.probe(page, workspace, id)
      expect(tools.map(({ name }) => name).sort()).toEqual([read, write].sort())
      connections.push({ provider, host, write, id })
    }

    const client = await personalClient(installation.url, 'Google Workspace write client')
    cleanup.defer(() => client.close())
    const tokens = await delegate(page, client, app.resource, false, async () => {
      for (const { provider, write } of connections) {
        await selectConsentTool(page, provider, write)
      }
    })
    const mcp = await connectMcp(app.resource, tokens.access_token)
    cleanup.defer(() => mcp.close())
    for (const { host, write, id } of connections) {
      const target = await findTool(mcp, id, write)
      const result = await mcp.callTool({
        name: 'patchbay.call',
        arguments: { ...target, arguments: {} },
      })
      expect(result.isError).not.toBe(true)
      expect(google.resource.calls.at(-1)).toMatchObject({
        method: 'tools/call',
        authorization: `Bearer access-${host}-secret-canary`,
      })
    }

    const calendar = connections.find(({ host }) => host === 'calendar')
    if (!calendar) {
      throw new Error('The Calendar write Connection is missing.')
    }

    const restrictedClient = await personalClient(installation.url, 'Calendar read client')
    cleanup.defer(() => restrictedClient.close())
    const limited = await delegate(page, restrictedClient, app.resource, false, async () => {
      await selectConsentTool(page, 'Calendar', 'list_calendars')
    })
    const restricted = await connectMcp(app.resource, limited.access_token)
    cleanup.defer(() => restricted.close())
    const target = await findTool(mcp, calendar.id, calendar.write)
    const calls = google.resource.calls.filter(({ method }) => method === 'tools/call').length
    await assertToolDenied(restricted, target)
    expect(google.resource.calls.filter(({ method }) => method === 'tools/call')).toHaveLength(
      calls,
    )
  },
)

postgresTest(
  'enabled Google Workspace Providers share the deployment app and request their own read scopes',
  async ({ installation, page }) => {
    postgresTest.setTimeout(60_000)
    await using cleanup = new AsyncDisposableStack()
    const google = await upstreamOAuthFixture(true, 'https://accounts.google.com')
    cleanup.defer(() => google.close())
    const app = await workspaceInstallation(installation)
    cleanup.defer(() => app.close())
    const workspace = await app.claim(page)
    await app.stop()

    google.controls.authorizationPath = '/o/oauth2/v2/auth'
    google.controls.tokenEndpoint = 'https://oauth2.googleapis.com/token'
    google.controls.resourceIssuer = 'https://accounts.google.com/'
    google.controls.registrationMode = 'unsupported'
    const clientId = 'patchbay-google-fixture.apps.googleusercontent.com'
    const server = app.launch([], undefined, undefined, {
      PATCHBAY_TEST_GOOGLE_ORIGIN: google.transportOrigin,
      PATCHBAY_GOOGLE_CLIENT_ID: clientId,
      PATCHBAY_GOOGLE_CLIENT_SECRET: 'patchbay-workspace-client-secret-canary',
      PATCHBAY_GOOGLE_PROVIDERS:
        'calendar,gmail,google-drive,google-docs,google-sheets,google-slides,google-tasks,google-chat,google-contacts',
    })
    cleanup.defer(async () => {
      await server.stop()
    })
    await server.ready()

    await page.goto(`${installation.url}/connections/new`)
    const cards = page.getByRole('list', { name: 'Apps', exact: true }).getByRole('listitem')
    await expect(cards.first()).toBeVisible()
    const showMore = page.getByRole('button', { name: /^Show more apps/ })

    while (await showMore.isVisible()) {
      await showMore.click()
    }

    await expect
      .poll(
        () => {
          return cards.evaluateAll((items) => {
            return items.flatMap((card) => {
              const logo = card.querySelector('img')

              if (logo?.complete && logo.naturalWidth > 0) {
                return []
              }

              return [card.querySelector('a')?.getAttribute('aria-label') ?? card.textContent]
            })
          })
        },
        { message: 'Every bundled app card has a loaded provider logo' },
      )
      .toEqual([])

    const providers = [
      ['Gmail', 'gmail', 'gmail.readonly', 'get_message'],
      ['Google Drive', 'drive', 'drive.readonly', 'search_files'],
      ['Google Docs', 'docs', 'documents.readonly', 'read_doc'],
      ['Google Sheets', 'sheets', 'spreadsheets.readonly', 'get_values'],
      ['Google Slides', 'slides', 'presentations.readonly', 'read_presentation'],
      ['Google Tasks', 'tasks', 'tasks.readonly', 'list_tasks'],
      [
        'Google Chat',
        'chat',
        'chat.spaces.readonly chat.memberships.readonly chat.messages.readonly',
        'search_messages',
      ],
      [
        'Google Contacts',
        'people',
        'contacts.readonly directory.readonly userinfo.profile',
        'search_contacts',
      ],
    ] as const
    google.resource.controls.scopedTools = Object.fromEntries(
      providers.map(([, host, , name]) => {
        return [
          `Bearer access-${host}-secret-canary`,
          [{ name, inputSchema: { type: 'object', properties: {} } }],
        ]
      }),
    )
    const connections: Array<{ provider: string; host: string; name: string; id: string }> = []
    for (const [provider, host, scope, name] of providers) {
      google.controls.resource =
        host === 'people'
          ? 'https://people.googleapis.com/mcp/v1'
          : `https://${host}mcp.googleapis.com/mcp/v1self`
      google.controls.scope = scope
        .split(' ')
        .map((suffix) => `https://www.googleapis.com/auth/${suffix}`)
        .join(' ')
      google.controls.account = host
      await visitWorkspaceAppSetup(page, `${installation.url}${workspace}`, provider)
      await expect(page.getByRole('button', { name: 'Set up OAuth' })).toBeVisible()
      await expect(page.getByRole('radio', { name: 'Read and write' })).toHaveCount(0)
      await page.getByRole('button', { name: 'Set up OAuth' }).click()
      await expect(page.getByRole('button', { name: 'Connect Google', exact: true })).toBeVisible()
      await consentWorkspaceOAuth(page, google, { managedGoogle: true })
      const auth = google.traffic.filter(({ path }) => path === '/o/oauth2/v2/auth').at(-1)
      const authorization = new URL(auth?.url ?? '')
      expect(authorization.searchParams.get('client_id')).toBe(clientId)
      expect(authorization.searchParams.get('scope')).toBe(google.controls.scope)
      expect(authorization.searchParams.get('resource')).toBe(google.controls.resource)
      const { id } = connectionIdSchema.parse({
        id: new URL(page.url()).pathname.split('/').at(-2),
      })
      await page.getByRole('button', { name: 'Confirm Connection' }).click()
      await expect(page.getByText('Connected with OAuth')).toBeVisible()
      const tools = await app.probe(page, workspace, id)
      expect(tools.map((tool) => tool.name)).toEqual([name])
      expect(google.resource.calls.at(-1)?.authorization).toBe(
        `Bearer access-${host}-secret-canary`,
      )
      if (host === 'people') {
        expect(google.resource.calls).toContainEqual(
          expect.objectContaining({
            method: 'initialize',
            authorization: 'Bearer access-people-secret-canary',
          }),
        )
      }
      connections.push({ provider, host, name, id })
    }

    const client = await personalClient(installation.url, 'Google Workspace client')
    cleanup.defer(() => client.close())
    const tokens = await delegate(page, client, app.resource, false, async () => {
      for (const { provider, name } of connections) {
        await selectConsentTool(page, provider, name)
      }
    })
    const mcp = await connectMcp(app.resource, tokens.access_token)
    cleanup.defer(() => mcp.close())
    for (const { host, name, id } of connections) {
      const target = await findTool(mcp, id, name)
      const result = await mcp.callTool({
        name: 'patchbay.call',
        arguments: { ...target, arguments: {} },
      })
      expect(result.isError).not.toBe(true)
      expect(google.resource.calls.at(-1)).toMatchObject({
        method: 'tools/call',
        authorization: `Bearer access-${host}-secret-canary`,
      })
    }
  },
)
