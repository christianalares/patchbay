import { consumerInstallation } from './consumer-installation.js'
import { expect, test } from './installation.js'

test('released Gmail recipe creates an OAuth Connection with exact bounded tools and safe setup guidance', async ({
  installation,
}, testInfo) => {
  const app = await consumerInstallation(installation)
  try {
    async function request(path: string, input?: unknown) {
      const response = await fetch(`${installation.url}/api/management/v1/${path}`, {
        method: input === undefined ? 'GET' : 'POST',
        headers: app.headers,
        ...(input === undefined ? {} : { body: JSON.stringify(input) }),
      })
      const body = await response.json()
      expect(response.status, JSON.stringify(body)).toBe(200)

      return body
    }
    const catalog = await request('catalog')
    const provider = catalog.providers.find((entry: { origin: string; providerId: string }) => {
      return entry.origin === 'bundled' && entry.providerId === 'gmail'
    })
    expect(provider?.status).toBe('compatible')
    const { writeFile } = await import('node:fs/promises')
    await writeFile(
      testInfo.outputPath('gmail-public-receipt.json'),
      `${JSON.stringify({ origin: provider.origin, providerId: provider.providerId, revision: provider.revision, digest: provider.digest, provenance: provider.provenance }, null, 2)}\n`,
    )
    const input = {
      origin: 'bundled',
      providerId: 'gmail',
      revision: provider.revision,
      digest: provider.digest,
      setupId: 'rest',
      name: 'Gmail Work',
      account: 'private-account-note-canary',
      resource: 'private-resource-note-canary',
      network: 'public',
      allowPlaintextCredentials: false,
      acknowledgeStale: false,
    }
    const preview = await request('catalog/create/preview', input)
    expect(preview.resolved.oauth).toMatchObject({
      issuer: 'https://accounts.google.com',
      metadataEndpoint: {
        url: 'https://accounts.google.com/.well-known/openid-configuration',
        network: 'public',
        allowLoopbackHttp: false,
      },
      authorizationEndpoint: {
        url: 'https://accounts.google.com/o/oauth2/v2/auth',
      },
      tokenEndpoint: { url: 'https://oauth2.googleapis.com/token' },
      clientAuthMethod: 'client_secret_post',
      scopes: ['https://www.googleapis.com/auth/gmail.readonly'],
      authorizationParameters: {
        access_type: 'offline',
        prompt: 'consent select_account',
        include_granted_scopes: 'false',
      },
    })
    const created = await request('catalog/create', {
      ...input,
      confirmation: preview.confirmation,
    })
    expect(created.credential).toMatchObject({
      type: 'oauth',
      configured: false,
    })
    const fork = await request('catalog/local/fork', {
      origin: 'bundled',
      providerId: 'gmail',
      revision: provider.revision,
      digest: provider.digest,
    })
    const authored = JSON.parse(fork.definitionJson)
    expect(Object.keys(authored.setups[0].target.document.paths).sort()).toEqual([
      '/users/{userId}/messages',
      '/users/{userId}/messages/{id}',
      '/users/{userId}/messages/{messageId}/attachments/{id}',
      '/users/{userId}/profile',
    ])
    const guide = await request(`connections/${created.id}/oauth/guidance`)
    expect(guide.saved.provenance).toEqual({
      origin: 'bundled',
      providerId: 'gmail',
      revision: provider.revision,
      digest: provider.digest,
    })
    expect(guide.saved.callback).toMatch(/\/api\/upstream\/oauth\/callback\/[a-f0-9]{64}$/)
    expect(guide.saved.prompt).toContain('H3 #38')
    expect(guide.saved.prompt).toContain('seven days')
    expect(guide.saved.prompt).not.toContain(input.account)
    expect(guide.saved.prompt).not.toContain(input.resource)
  } finally {
    await app.server.stop()
  }
})

test('fresh Gmail grant without refresh material reports its access-only limit and never borrows a sibling grant', async ({
  installation,
  page,
}) => {
  const { gmailHarness } = await import('./gmail.js')
  const h = await gmailHarness(installation)
  let client: Awaited<ReturnType<typeof h.consumer>> | undefined
  try {
    const sibling = await h.create('Gmail Private')
    await h.authorize(sibling.id, 'private')
    h.upstream.oauth.controls.omitInitialRefresh = true
    h.upstream.oauth.controls.expiresIn = 120
    const work = await h.create()
    const grant = await h.authorize(work.id)
    expect(grant.preview.refreshTokenAvailable).toBe(false)
    const status = await h.request(`connections/${work.id}/oauth`)
    expect(status.body.grant).toMatchObject({ refreshTokenAvailable: false })
    await h.signInOwner(page)
    await page.goto(`${installation.url}/connections`)
    await page.getByRole('link', { name: 'Inspect Gmail Work', exact: true }).click()
    await page.getByRole('link', { name: 'Authentication', exact: true }).click()
    await expect(
      page.getByRole('paragraph').filter({
        hasText: 'Not returned; access-token lifetime only. Reconnect before unattended use.',
      }),
    ).toBeVisible()
    client = await h.consumer(page, [work.id, sibling.id])
    const profile = await client.item(work.id, '/users/{userId}/profile')
    const first = await client.call(profile, { path: { userId: 'me' } })
    expect(first.result.structuredContent.emailAddress).toBe('work@example.test')
    await installation.advanceClock(70_000)
    const expired = await client.call(profile, { path: { userId: 'me' } })
    expect(expired.error?.data.code).toBe('CONNECTION_REAUTH_REQUIRED')
    expect(h.upstream.calls).toHaveLength(1)
    expect(
      h.upstream.oauth.traffic.filter((entry) => entry.body.get('grant_type') === 'refresh_token'),
    ).toHaveLength(0)
  } finally {
    await client?.client.close()
    await h.close()
  }
})

test('Owner opens the selected Gmail app recipe before entering secrets and retains failed setup input', async ({
  installation,
  page,
}, testInfo) => {
  const { gmailHarness } = await import('./gmail.js')
  const h = await gmailHarness(installation)
  try {
    await h.signInOwner(page)
    await page.goto(`${installation.url}/connections`)
    await page.getByRole('link', { name: 'Add Connection', exact: true }).click()
    await page.getByRole('link', { name: 'Gmail', exact: true }).click()
    await page.getByLabel('Connection name', { exact: true }).fill('Gmail Work')
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await page.getByRole('button', { name: 'Add connection', exact: true }).click()
    await expect(page.getByLabel('Google client ID', { exact: true })).toBeVisible()
    await expect(page.getByLabel('Google client secret', { exact: true })).toBeVisible()
    await page.getByText('Setup help and account details', { exact: true }).click()
    await page.getByText('Advanced OAuth setup', { exact: true }).click()
    const input = page.getByLabel('OAuth app setup JSON')
    const draftJson = await input.inputValue()
    const draft = JSON.parse(draftJson)
    expect(draft.issuer).toBe('https://accounts.google.com')
    expect(draft.metadataEndpoint.url).toBe(
      'https://accounts.google.com/.well-known/openid-configuration',
    )
    expect(draft.authorizationParameters).toEqual({
      access_type: 'offline',
      prompt: 'consent select_account',
      include_granted_scopes: 'false',
    })
    expect(draft.clientSecret).toBeUndefined()
    await expect(page.getByRole('paragraph').filter({ hasText: h.released.digest })).toBeVisible()
    await expect(
      page.getByRole('paragraph').filter({
        hasText: /External Testing authorizations and refresh tokens expire seven days/,
      }),
    ).toBeVisible()
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], {
      origin: installation.url,
    })
    await page.getByRole('button', { name: 'Copy prompt to your agent', exact: true }).click()
    const copied = await page.evaluate(() => navigator.clipboard.readText())
    const promptValue = await page.getByLabel('Agent setup prompt', { exact: true }).inputValue()
    expect(copied).toBe(promptValue)
    expect(copied).toContain(h.released.digest)
    expect(copied).toContain('H3 #38')
    expect(copied).not.toContain('secret-canary')
    const failed = JSON.stringify(
      { ...h.oauthSetup, clientSecret: 'failed-gmail-app-secret-canary' },
      null,
      2,
    )
    h.upstream.oauth.controls.metadataMode = 'issuer'
    await input.fill(failed)
    await page.getByRole('button', { name: 'Save advanced app setup', exact: true }).click()
    await expect(page.getByRole('alert').first()).toBeVisible()
    await expect(input).toHaveValue(failed)
    expect(h.upstream.oauth.traffic.filter((entry) => entry.path === '/metadata')).toHaveLength(0)
    expect(h.upstream.calls).toHaveLength(0)
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({
      path: testInfo.outputPath('gmail-desktop-guidance.png'),
      animations: 'disabled',
    })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.evaluate(() => window.scrollTo(0, 0))
    const dialogFits = await page
      .getByRole('main')
      .evaluate((dialog) => dialog.scrollWidth <= dialog.clientWidth)
    expect(dialogFits).toBe(true)
    await page.screenshot({
      path: testInfo.outputPath('gmail-mobile-guidance.png'),
      animations: 'disabled',
    })
    expect(JSON.stringify(h.output())).not.toContain('failed-gmail-app-secret-canary')
  } finally {
    await h.close()
  }
})

test('Gmail routes each account once, preserves metadata/full MIME JSON and requires explicit pages and bounded inputs', async ({
  installation,
  page,
}) => {
  const { gmailHarness } = await import('./gmail.js')
  const h = await gmailHarness(installation)
  let c: Awaited<ReturnType<typeof h.consumer>> | undefined
  try {
    const work = await h.create()
    const personal = await h.create('Gmail Private')
    const a = await h.authorize(work.id, 'work')
    const b = await h.authorize(personal.id, 'private')
    expect(a.attempt.attemptId).not.toBe(b.attempt.attemptId)
    expect(a.attempt.headers.Cookie).not.toBe(b.attempt.headers.Cookie)
    for (const grant of [a, b]) {
      const auth = new URL(grant.attempt.authorizationUrl)
      expect(Object.fromEntries(auth.searchParams)).toMatchObject({
        client_id: 'shared-client',
        scope: 'https://www.googleapis.com/auth/gmail.readonly',
        response_type: 'code',
        code_challenge_method: 'S256',
        redirect_uri: grant.attempt.callback.origin + grant.attempt.callback.pathname,
        access_type: 'offline',
        prompt: 'consent select_account',
        include_granted_scopes: 'false',
      })
      expect(auth.searchParams.has('resource')).toBe(false)
      expect(auth.searchParams.has('login_hint')).toBe(false)
      expect(grant.preview.accountVerified).toBe(false)
      expect(grant.preview.refreshTokenAvailable).toBe(true)
    }
    const exchanges = h.upstream.oauth.traffic.filter((entry) => entry.path === '/token')
    expect(exchanges).toHaveLength(2)
    for (const exchange of exchanges) {
      expect(exchange.body.get('client_secret')).toBe('gmail-app-secret-canary')
      expect(exchange.body.get('resource')).toBeNull()
      expect(exchange.body.get('redirect_uri')).toBe(
        a.attempt.callback.origin + a.attempt.callback.pathname,
      )
      expect(exchange.cookie).toBe('')
    }
    expect(h.upstream.calls).toHaveLength(0)
    c = await h.consumer(page, [work.id, personal.id])
    const inventory = await c.items()
    expect(inventory).toHaveLength(8)
    const profile = await c.item(work.id, '/users/{userId}/profile')
    const privateProfile = await c.item(personal.id, '/users/{userId}/profile')
    const workIdentity = await c.call(profile, { path: { userId: 'me' } })
    expect(workIdentity.result.structuredContent.emailAddress).toBe('work@example.test')
    const privateIdentity = await c.call(privateProfile, {
      path: { userId: 'me' },
    })
    expect(privateIdentity.result.structuredContent.emailAddress).toBe('private@example.test')
    const list = await c.item(work.id, '/users/{userId}/messages')
    const first = await c.call(list, {
      path: { userId: 'me' },
      query: { q: 'subject:"a+b" & is:unread', maxResults: 100 },
    })
    expect(first.result.structuredContent.nextPageToken).toBe('next + page')
    expect(h.upstream.calls).toHaveLength(3)
    const next = await c.call(list, {
      path: { userId: 'me' },
      query: { pageToken: first.result.structuredContent.nextPageToken },
    })
    expect(next.result.structuredContent).toEqual({})
    const message = await c.item(work.id, '/users/{userId}/messages/{id}')
    const metadata = await c.call(message, {
      path: { userId: 'me', id: 'work-message +' },
      query: { format: 'metadata' },
    })
    expect(metadata.result.structuredContent.payload.headers).toEqual([
      { name: 'Subject', value: 'gmail-subject-content-canary' },
    ])
    expect(metadata.result.structuredContent.payload.parts).toBeUndefined()
    const full = await c.call(message, {
      path: { userId: 'me', id: 'work-message +' },
      query: { format: 'full' },
    })
    expect(full.result.structuredContent.payload.parts).toEqual([
      {
        mimeType: 'text/html',
        body: {
          data: 'PGI-Z21haWwtYm9keS1jb250ZW50LWNhbmFyeTwvYj4_',
          size: 32,
        },
      },
      {
        filename: 'report.pdf',
        body: { attachmentId: 'never-fetch-attachment', size: 1234 },
      },
    ])
    expect(full.result.structuredContent.future).toEqual({
      preserve: [null, true, { nested: 'JSON' }],
    })
    expect(h.upstream.calls.map((call) => call.url)).toEqual([
      '/gmail/v1/users/me/profile',
      '/gmail/v1/users/me/profile',
      '/gmail/v1/users/me/messages?q=subject%3A%22a%2Bb%22%20%26%20is%3Aunread&maxResults=100',
      '/gmail/v1/users/me/messages?pageToken=next%20%2B%20page',
      '/gmail/v1/users/me/messages/work-message%20%2B?format=metadata',
      '/gmail/v1/users/me/messages/work-message%20%2B?format=full',
    ])
    expect(
      h.upstream.calls.every((call) => {
        return call.method === 'GET' && call.body === '' && !call.headers.cookie
      }),
    ).toBe(true)
    expect(h.upstream.calls[0]?.headers.authorization).not.toBe(
      h.upstream.calls[1]?.headers.authorization,
    )
    for (const args of [
      {},
      { path: {} },
      { path: { userId: 7 } },
      { path: { userId: 'another@example.test' } },
      { path: { userId: 'me' }, query: { format: 'raw' } },
      { path: { userId: 'me' }, body: {} },
      { path: { userId: 'me', account: 'private' } },
    ]) {
      const invalidProfile = await c.call(profile, args)
      expect(invalidProfile.error?.data.code).toBe('INPUT_INVALID')
    }
    for (const query of [
      { labelIds: ['INBOX'] },
      { maxResults: 101 },
      { maxResults: 0 },
      { includeSpamTrash: true },
      { q: null },
    ]) {
      const invalidList = await c.call(list, { path: { userId: 'me' }, query })
      expect(invalidList.error?.data.code).toBe('INPUT_INVALID')
    }
    for (const args of [
      { path: { userId: 'me', id: 'x' } },
      { path: { userId: 'me', id: 'x' }, query: { format: 'raw' } },
      { path: { userId: 'me', id: '' }, query: { format: 'full' } },
      { path: { userId: 'me', id: '../escape' }, query: { format: 'full' } },
      {
        path: { userId: 'me', id: 'x' },
        query: { format: 'full', metadataHeaders: ['Subject'] },
      },
      {
        path: { userId: 'me', id: 'x' },
        query: { format: 'full' },
        endpoint: 'https://foreign.example',
      },
    ]) {
      const invalidMessage = await c.call(message, args)
      expect(invalidMessage.error?.data.code).toBe('INPUT_INVALID')
    }
    expect(h.upstream.calls).toHaveLength(6)
    await h.restart()
    const restartedWork = await c.call(profile, { path: { userId: 'me' } })
    expect(restartedWork.result.structuredContent.emailAddress).toBe('work@example.test')
    const restartedPrivate = await c.call(privateProfile, {
      path: { userId: 'me' },
    })
    expect(restartedPrivate.result.structuredContent.emailAddress).toBe('private@example.test')
    expect(h.upstream.oauth.traffic.filter((entry) => entry.path === '/token')).toHaveLength(2)
    const activity = await h.request('activity')
    const guidance = await h.request(`connections/${work.id}/oauth/guidance`)
    const diagnostics = JSON.stringify([activity.body, guidance.body, h.output()])
    for (const canary of [
      'secret-canary',
      'gmail-subject-content-canary',
      'gmail-snippet-content-canary',
      'PGI-Z21haWwt',
    ]) {
      expect(diagnostics).not.toContain(canary)
    }
  } finally {
    await c?.client.close()
    await h.close()
  }
})

test('Gmail attachment bytes require a separate permitted call on the same mailbox', async ({
  installation,
  page,
}) => {
  const { gmailHarness } = await import('./gmail.js')
  const h = await gmailHarness(installation)
  let c: Awaited<ReturnType<typeof h.consumer>> | undefined
  try {
    const work = await h.create()
    await h.authorize(work.id)
    c = await h.consumer(page, [work.id])
    const message = await c.item(work.id, '/users/{userId}/messages/{id}')
    const attachment = await c.item(
      work.id,
      '/users/{userId}/messages/{messageId}/attachments/{id}',
    )
    const messageId = 'work-message +'
    const full = await c.call(message, {
      path: { userId: 'me', id: messageId },
      query: { format: 'full' },
    })
    const id = full.result.structuredContent.payload.parts[1].body.attachmentId
    expect(h.upstream.calls).toHaveLength(1)

    const path = { userId: 'me', messageId, id }
    for (const args of [
      { path: { userId: 'me', id } },
      { path: { ...path, id: '../escape' } },
      { path: { ...path, userId: 'other@example.test' } },
      { path, query: { alt: 'media' } },
    ]) {
      const invalid = await c.call(attachment, args)
      expect(invalid.error?.data.code).toBe('INPUT_INVALID')
    }
    expect(h.upstream.calls).toHaveLength(1)

    h.upstream.controls.output = { size: 3, data: '-_8A' }
    const fetched = await c.call(attachment, { path })
    expect(fetched.result.structuredContent).toEqual({ size: 3, data: '-_8A' })
    expect(h.upstream.calls.at(-1)).toMatchObject({
      url: '/gmail/v1/users/me/messages/work-message%20%2B/attachments/never-fetch-attachment',
      method: 'GET',
      account: 'work',
      body: '',
    })

    h.upstream.controls.output = { size: '3', data: '-_8A' }
    const malformed = await c.call(attachment, { path })
    expect(malformed.error?.data.code).toBe('UPSTREAM_INVALID_RESULT')
    expect(malformed.result).toBeUndefined()

    await h.grant(c.group, work.id, 'read-only')
    const denied = await c.call(attachment, { path })
    expect(denied.error?.data.code).toBe('TOOL_UNAVAILABLE')
    expect(h.upstream.calls).toHaveLength(3)
  } finally {
    await c?.client.close()
    await h.close()
  }
})

test('Gmail callback enforces issuer, state, cookie and S256 binding before the single code exchange', async ({
  installation,
}) => {
  const { gmailHarness } = await import('./gmail.js')
  const h = await gmailHarness(installation)
  try {
    const work = await h.create()
    const personal = await h.create('Gmail Private')
    const a = await h.start(work.id)
    const b = await h.start(personal.id, 'private')
    const count = () => {
      return h.upstream.oauth.traffic.filter((entry) => entry.path === '/token').length
    }
    const landing = await fetch(a.callback)
    expect(landing.status).toBe(200)
    expect(landing.headers.get('referrer-policy')).toBe('no-referrer')
    for (const transform of [
      (url: URL) => url.searchParams.delete('iss'),
      (url: URL) => url.searchParams.set('iss', 'https://foreign.example'),
      (url: URL) => {
        return url.searchParams.set('state', b.callback.searchParams.get('state') ?? '')
      },
      (url: URL) => url.searchParams.append('code', 'duplicate'),
    ]) {
      const url = new URL(a.callback)
      transform(url)
      const result = await h.complete(a, url.search)
      expect(result.status).not.toBe(200)
    }
    const swappedCookie = await h.complete({ ...a, headers: b.headers })
    expect(swappedCookie.status).not.toBe(200)
    expect(count()).toBe(0)
    const good = await h.complete(a)
    expect(good.status, JSON.stringify(good.body)).toBe(200)
    const replayed = await h.complete(a)
    expect(replayed.status).not.toBe(200)
    expect(count()).toBe(1)
    const otherCompleted = await h.complete(b)
    expect(otherCompleted.status).toBe(200)
    expect(count()).toBe(2)
    expect(h.upstream.calls).toHaveLength(0)
    expect(JSON.stringify([good.body, h.output()])).not.toContain('secret-canary')
  } finally {
    await h.close()
  }
})

test('Gmail partial scopes block confirmation while broader scopes add no operations or group authority', async ({
  installation,
  page,
}) => {
  const { gmailHarness, gmailScope } = await import('./gmail.js')
  const h = await gmailHarness(installation)
  let c: Awaited<ReturnType<typeof h.consumer>> | undefined
  try {
    const work = await h.create()
    h.upstream.oauth.controls.scope = 'https://www.googleapis.com/auth/gmail.metadata'
    const partial = await h.start(work.id)
    const staged = await h.complete(partial)
    expect(staged.status).toBe(200)
    expect(staged.body.requiredScopesMissing).toBe(true)
    const denied = await h.request(
      `connections/${work.id}/oauth/confirm`,
      {
        revision: partial.revision,
        attemptId: partial.attemptId,
        confirmUnverifiedAccount: true,
      },
      'POST',
      partial.headers,
    )
    expect(denied.status).not.toBe(200)
    const unconfigured = await h.request(`connections/${work.id}`)
    expect(unconfigured.body.credential.configured).toBe(false)
    expect(h.upstream.calls).toHaveLength(0)
    h.upstream.oauth.controls.scope = `${gmailScope} https://www.googleapis.com/auth/gmail.modify`
    const broad = await h.authorize(work.id)
    expect(broad.preview.scopes).toEqual([
      gmailScope,
      'https://www.googleapis.com/auth/gmail.modify',
    ])
    c = await h.consumer(page, [work.id])
    const inventory = await c.items()
    expect(inventory).toHaveLength(4)
    const profile = await c.item(work.id, '/users/{userId}/profile')
    await h.grant(c.group, work.id, 'read-only')
    const unclassified = await c.call(profile, { path: { userId: 'me' } })
    expect(unclassified.error?.data.code).toBe('TOOL_UNAVAILABLE')
    expect(h.upstream.calls).toHaveLength(0)
    const policy = await h.request(`access-groups/${c.group.id}/grants/${work.id}/tools`)
    const tool = policy.body.tools.find((entry: { id: string }) => entry.id === profile.toolId)
    expect(tool.classification.value).toBe('unknown')
    const classified = await h.request(
      `connections/${work.id}/tools/${profile.toolId}/classification`,
      {
        definitionFingerprint: tool.fingerprint,
        observationRevision: tool.observationRevision,
        classificationRevision: tool.classificationRevision,
        classification: 'read-only',
      },
      'PUT',
    )
    expect(classified.status).toBe(200)
    const permitted = await c.call(profile, { path: { userId: 'me' } })
    expect(permitted.result.structuredContent.emailAddress).toBe('work@example.test')
    const current = await h.request(`access-groups/${c.group.id}`)
    const removed = await h.request(
      `access-groups/${c.group.id}/grants/${work.id}`,
      { revision: current.body.revision },
      'DELETE',
    )
    expect(removed.status).toBe(200)
    const revoked = await c.call(profile, { path: { userId: 'me' } })
    expect(revoked.error?.data.code).toBe('TOOL_UNAVAILABLE')
    const remaining = await c.items()
    expect(remaining).toHaveLength(0)
    expect(h.upstream.calls).toHaveLength(1)
  } finally {
    await c?.client.close()
    await h.close()
  }
})

test('Gmail concurrent expiry rotates one grant durably and an omitted replacement stays within that same grant', async ({
  installation,
  page,
}) => {
  const { gmailHarness } = await import('./gmail.js')
  const h = await gmailHarness(installation)
  let c: Awaited<ReturnType<typeof h.consumer>> | undefined
  try {
    h.upstream.oauth.controls.expiresIn = 120
    const work = await h.create()
    await h.authorize(work.id)
    const personal = await h.create('Gmail Private')
    h.upstream.oauth.controls.expiresIn = 3600
    await h.authorize(personal.id, 'private')
    c = await h.consumer(page, [work.id, personal.id])
    const profile = await c.item(work.id, '/users/{userId}/profile')
    const privateProfile = await c.item(personal.id, '/users/{userId}/profile')
    await installation.advanceClock(70_000)
    h.upstream.oauth.controls.expiresIn = 120
    h.upstream.oauth.controls.holdToken = true
    const first = c.call(profile, { path: { userId: 'me' } })
    const second = c.call(profile, { path: { userId: 'me' } })
    await expect
      .poll(() => {
        return h.upstream.oauth.traffic.filter(
          (entry) => entry.body.get('grant_type') === 'refresh_token',
        ).length
      })
      .toBe(1)
    expect(h.upstream.calls).toHaveLength(0)
    h.upstream.oauth.controls.holdToken = false
    h.upstream.oauth.release()
    const results = await Promise.all([first, second])
    expect(results.map((entry) => entry.result.structuredContent.emailAddress)).toEqual([
      'work@example.test',
      'work@example.test',
    ])
    const before = h.upstream.calls[0]?.headers.authorization
    await h.restart()
    const restarted = await c.call(profile, { path: { userId: 'me' } })
    expect(restarted.result.structuredContent.emailAddress).toBe('work@example.test')
    expect(h.upstream.calls[2]?.headers.authorization).toBe(before)
    h.upstream.oauth.controls.omitRefresh = true
    await installation.advanceClock(70_000)
    const omittedReplacement = await c.call(profile, {
      path: { userId: 'me' },
    })
    expect(omittedReplacement.result.structuredContent.emailAddress).toBe('work@example.test')
    await h.restart()
    await installation.advanceClock(70_000)
    const retainedReplacement = await c.call(profile, {
      path: { userId: 'me' },
    })
    expect(retainedReplacement.result.structuredContent.emailAddress).toBe('work@example.test')
    const rotations = h.upstream.oauth.traffic.filter(
      (entry) => entry.body.get('grant_type') === 'refresh_token',
    )
    expect(rotations).toHaveLength(3)
    expect(rotations[0]?.body.get('refresh_token')).not.toBe(
      rotations[1]?.body.get('refresh_token'),
    )
    expect(rotations[1]?.body.get('refresh_token')).toBe(rotations[2]?.body.get('refresh_token'))
    const privateResult = await c.call(privateProfile, {
      path: { userId: 'me' },
    })
    expect(privateResult.result.structuredContent.emailAddress).toBe('private@example.test')
    expect(h.upstream.calls.at(-1)?.account).toBe('private')
    expect(JSON.stringify(h.output())).not.toContain('secret-canary')
  } finally {
    h.upstream.oauth.release()
    await c?.client.close()
    await h.close()
  }
})

test('allowlisted Gmail callback scope annotations never establish token scope authority', async ({
  installation,
}) => {
  const { gmailHarness } = await import('./gmail.js')
  const h = await gmailHarness(installation)
  try {
    const work = await h.create()
    h.upstream.oauth.controls.scope = 'https://www.googleapis.com/auth/gmail.metadata'
    const attempt = await h.start(work.id)
    const annotated = new URL(attempt.callback)
    annotated.searchParams.set(
      'scope',
      'https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.modify',
    )
    const staged = await h.complete(attempt, annotated.search)
    expect(staged.status, JSON.stringify(staged.body)).toBe(200)
    expect(staged.body.scopes).toEqual(['https://www.googleapis.com/auth/gmail.metadata'])
    expect(staged.body.requiredScopesMissing).toBe(true)
    const refused = await h.request(
      `connections/${work.id}/oauth/confirm`,
      {
        revision: attempt.revision,
        attemptId: attempt.attemptId,
        confirmUnverifiedAccount: true,
      },
      'POST',
      attempt.headers,
    )
    expect(refused.status).not.toBe(200)
    h.upstream.oauth.controls.omitScope = true
    h.upstream.oauth.controls.omitExpiry = true
    const next = await h.start(work.id)
    const missing = new URL(next.callback)
    missing.searchParams.set('scope', 'https://www.googleapis.com/auth/gmail.modify')
    const unreported = await h.complete(next, missing.search)
    expect(unreported.status).toBe(200)
    expect(unreported.body.scopes).toBeNull()
    expect(unreported.body.expiresAt).toBeNull()
    expect(h.upstream.calls).toHaveLength(0)
    const forbidden = await h.request(`connections/${work.id}/oauth/setup`, {
      revision: next.revision,
      setup: {
        ...h.oauthSetup,
        authorizationParameters: {
          scope: 'https://www.googleapis.com/auth/gmail.modify',
        },
      },
    })
    expect(forbidden.status).not.toBe(200)
    expect(h.upstream.oauth.traffic.filter((entry) => entry.path === '/token')).toHaveLength(2)
  } finally {
    await h.close()
  }
})

for (const failure of [401, 403, 429, 'lost'] as const) {
  test(`Gmail ${failure} failure never replays a tool or borrows another Connection's token`, async ({
    installation,
    page,
  }) => {
    const { gmailHarness } = await import('./gmail.js')
    const h = await gmailHarness(installation)
    let c: Awaited<ReturnType<typeof h.consumer>> | undefined
    try {
      const work = await h.create()
      await h.authorize(work.id)
      const personal = await h.create('Gmail Private')
      await h.authorize(personal.id, 'private')
      c = await h.consumer(page, [work.id, personal.id])
      const profile = await c.item(work.id, '/users/{userId}/profile')
      const sibling = await c.item(personal.id, '/users/{userId}/profile')
      if (failure === 'lost') {
        h.upstream.controls.lost = true
      } else {
        h.upstream.controls.status = failure
      }
      const failed = await c.call(profile, { path: { userId: 'me' } })
      expect(failed.error?.data.code).toBe(
        failure === 401 || failure === 403
          ? 'CONNECTION_REAUTH_REQUIRED'
          : failure === 429
            ? 'UPSTREAM_RATE_LIMITED'
            : 'UPSTREAM_UNAVAILABLE',
      )
      expect(h.upstream.calls).toHaveLength(1)
      expect(h.upstream.oauth.traffic.filter((entry) => entry.path === '/token')).toHaveLength(2)
      h.upstream.controls.status = 200
      h.upstream.controls.lost = false
      if (failure === 401 || failure === 403) {
        const blocked = await c.call(profile, { path: { userId: 'me' } })
        expect(blocked.error?.data.code).toBe('CONNECTION_REAUTH_REQUIRED')
        expect(h.upstream.calls).toHaveLength(1)
      }
      const privateResult = await c.call(sibling, { path: { userId: 'me' } })
      expect(privateResult.result.structuredContent.emailAddress).toBe('private@example.test')
      expect(h.upstream.calls).toHaveLength(2)
      expect(h.upstream.calls[0]?.headers.authorization).not.toBe(
        h.upstream.calls[1]?.headers.authorization,
      )
      const history = await h.request('activity')
      for (const canary of ['secret-canary', 'gmail-error-content-canary']) {
        expect(JSON.stringify([failed, history.body, h.output()])).not.toContain(canary)
      }
    } finally {
      await c?.client.close()
      await h.close()
    }
  })
}

for (const tokenMode of ['invalid', 'invalid_client', 'lost']) {
  test(`Gmail ${tokenMode} refresh requires fresh reconnect without replay or automatic consent`, async ({
    installation,
    page,
  }) => {
    const { gmailHarness } = await import('./gmail.js')
    const h = await gmailHarness(installation)
    let c: Awaited<ReturnType<typeof h.consumer>> | undefined
    try {
      h.upstream.oauth.controls.expiresIn = 120
      const work = await h.create()
      await h.authorize(work.id)
      h.upstream.oauth.controls.expiresIn = 3600
      const personal = await h.create('Gmail Private')
      await h.authorize(personal.id, 'private')
      c = await h.consumer(page, [work.id, personal.id])
      const profile = await c.item(work.id, '/users/{userId}/profile')
      const sibling = await c.item(personal.id, '/users/{userId}/profile')
      await installation.advanceClock(70_000)
      h.upstream.oauth.controls.tokenMode = tokenMode
      const result = await c.call(profile, { path: { userId: 'me' } })
      expect(result.error?.data.code).toBe('CONNECTION_REAUTH_REQUIRED')
      expect(h.upstream.calls).toHaveLength(0)
      expect(
        h.upstream.oauth.traffic.filter(
          (entry) => entry.body.get('grant_type') === 'refresh_token',
        ),
      ).toHaveLength(1)
      await h.restart()
      const afterRestart = await c.call(profile, { path: { userId: 'me' } })
      expect(afterRestart.error?.data.code).toBe('CONNECTION_REAUTH_REQUIRED')
      expect(
        h.upstream.oauth.traffic.filter(
          (entry) => entry.body.get('grant_type') === 'refresh_token',
        ),
      ).toHaveLength(1)
      expect(h.upstream.oauth.traffic.filter((entry) => entry.path === '/authorize')).toHaveLength(
        2,
      )
      const privateResult = await c.call(sibling, { path: { userId: 'me' } })
      expect(privateResult.result.structuredContent.emailAddress).toBe('private@example.test')
      expect(h.upstream.calls).toHaveLength(1)
      expect(JSON.stringify([result, h.output()])).not.toContain('secret-canary')
    } finally {
      await c?.client.close()
      await h.close()
    }
  })
}

test('Gmail same-app/account reuse keeps local grants separate while external revocation reveals provider coupling', async ({
  installation,
  page,
}) => {
  const { gmailHarness } = await import('./gmail.js')
  const h = await gmailHarness(installation)
  let c: Awaited<ReturnType<typeof h.consumer>> | undefined
  try {
    const first = await h.create('Gmail One')
    await h.authorize(first.id, 'same-account')
    const second = await h.create('Gmail Two')
    await h.authorize(second.id, 'same-account')
    expect(first.id).not.toBe(second.id)
    c = await h.consumer(page, [first.id, second.id])
    const one = await c.item(first.id, '/users/{userId}/profile')
    const two = await c.item(second.id, '/users/{userId}/profile')
    const firstIdentity = await c.call(one, { path: { userId: 'me' } })
    expect(firstIdentity.result.structuredContent.emailAddress).toBe('same-account@example.test')
    const secondIdentity = await c.call(two, { path: { userId: 'me' } })
    expect(secondIdentity.result.structuredContent.emailAddress).toBe('same-account@example.test')
    expect(h.upstream.calls[0]?.headers.authorization).not.toBe(
      h.upstream.calls[1]?.headers.authorization,
    )
    const current = await h.request(`connections/${first.id}`)
    const disconnect = await h.request(`connections/${first.id}/oauth/disconnect`, {
      revision: current.body.revision,
    })
    expect(disconnect.body.remoteRevocation).toBe('not-requested')
    const afterDisconnect = await c.call(two, { path: { userId: 'me' } })
    expect(afterDisconnect.result.structuredContent.emailAddress).toBe('same-account@example.test')
    // An explicit external operator action models Google's project/account-wide grant revocation.
    h.upstream.oauth.revokeAccount('same-account')
    const afterRevocation = await c.call(two, { path: { userId: 'me' } })
    expect(afterRevocation.error?.data.code).toBe('CONNECTION_REAUTH_REQUIRED')
    expect(h.upstream.calls).toHaveLength(4)
    const guidance = await h.request(`connections/${second.id}/oauth/guidance`)
    expect(guidance.body.applied.prompt).toContain(
      'Separate client IDs in one project do not establish',
    )
    expect(guidance.body.applied.prompt).toContain('unknown external copies')
    expect(h.upstream.oauth.traffic.filter((entry) => entry.path === '/token')).toHaveLength(2)
  } finally {
    await c?.client.close()
    await h.close()
  }
})

test('Gmail CLI creates from the bundled recipe and prints the same non-secret OAuth guide', async ({
  installation,
}) => {
  const { join } = await import('node:path')
  const { issue } = await import('./management.js')
  const app = await consumerInstallation(installation)
  const cliDir = join(installation.directory, 'gmail-cli')
  try {
    const issued = await issue(installation.url, app.cookie, 'Gmail CLI')
    const login = await installation
      .launch(
        [
          'auth',
          'login',
          '--url',
          installation.url,
          '--profile',
          'gmail',
          '--cli-dir',
          cliDir,
          '--token-stdin',
        ],
        false,
        issued.token,
      )
      .result()
    expect(login.code).toBe(0)
    async function command(args: string[], input?: unknown) {
      return installation
        .launch(
          [
            ...args,
            '--profile',
            'gmail',
            '--cli-dir',
            cliDir,
            ...(input === undefined ? [] : ['--input-stdin']),
          ],
          false,
          input === undefined ? undefined : JSON.stringify(input),
        )
        .result()
    }
    const listed = await command(['catalog', 'list', '--json'])
    expect(listed.code).toBe(0)
    const provider = JSON.parse(listed.stdout).providers.find(
      (entry: { origin: string; providerId: string }) => {
        return entry.origin === 'bundled' && entry.providerId === 'gmail'
      },
    )
    const input = {
      origin: 'bundled',
      providerId: 'gmail',
      revision: provider.revision,
      digest: provider.digest,
      setupId: 'rest',
      name: 'CLI Gmail',
      account: 'private-account-note-canary',
      resource: 'private-resource-note-canary',
      network: 'public',
      allowPlaintextCredentials: false,
      acknowledgeStale: false,
    }
    const preview = await command(['catalog', 'create-preview', '--json'], input)
    expect(preview.code, preview.stderr).toBe(0)
    const created = await command(['catalog', 'create', '--json'], {
      ...input,
      confirmation: JSON.parse(preview.stdout).confirmation,
    })
    expect(created.code, created.stderr).toBe(0)
    const id = JSON.parse(created.stdout).id
    const printed = await command(['connection', 'oauth-prompt', '--id', id])
    expect(printed.code, printed.stderr).toBe(0)
    const response = await fetch(
      `${installation.url}/api/management/v1/connections/${id}/oauth/guidance`,
      { headers: app.headers },
    )
    const guide = await response.json()
    expect(printed.stdout).toBe(`${guide.saved.prompt}\n`)
    expect(printed.stdout).toContain(provider.digest)
    expect(printed.stdout).toContain('H3 #38')
    for (const canary of [issued.token, input.account, input.resource]) {
      expect(printed.stdout).not.toContain(canary)
    }
  } finally {
    await app.server.stop()
  }
})

test('Gmail administrator denial and mismatched error issuer fail safely without token exchange or mailbox probes', async ({
  installation,
}) => {
  const { gmailHarness } = await import('./gmail.js')
  const h = await gmailHarness(installation)
  try {
    const work = await h.create()
    h.upstream.oauth.controls.authorizationError = 'access_denied'
    const attempt = await h.start(work.id)
    const swapped = new URL(attempt.callback)
    swapped.searchParams.set('iss', 'https://foreign.example')
    const rejected = await h.complete(attempt, swapped.search)
    expect(rejected.status).not.toBe(200)
    const denied = await h.complete(attempt)
    expect(denied.status).not.toBe(200)
    expect(h.upstream.oauth.traffic.filter((entry) => entry.path === '/token')).toHaveLength(0)
    expect(h.upstream.calls).toHaveLength(0)
    const guidance = await h.request(`connections/${work.id}/oauth/guidance`)
    expect(guidance.body.saved.prompt).toContain(
      'Workspace admins/account protection can deny consent',
    )
    expect(JSON.stringify([rejected.body, denied.body, h.output()])).not.toContain(
      'admin-denial-content-canary',
    )
  } finally {
    await h.close()
  }
})

test('Gmail validates known envelopes without forwarding malformed or oversized partial results', async ({
  installation,
  page,
}) => {
  const { gmailHarness } = await import('./gmail.js')
  const h = await gmailHarness(installation)
  let c: Awaited<ReturnType<typeof h.consumer>> | undefined
  try {
    const work = await h.create()
    await h.authorize(work.id)
    c = await h.consumer(page, [work.id])
    const profile = await c.item(work.id, '/users/{userId}/profile')
    const list = await c.item(work.id, '/users/{userId}/messages')
    const message = await c.item(work.id, '/users/{userId}/messages/{id}')
    const path = { userId: 'me' }
    for (const [tool, args, output] of [
      [profile, { path }, { emailAddress: 7 }],
      [list, { path }, { messages: ['not-an-object'] }],
      [message, { path: { ...path, id: 'x' }, query: { format: 'metadata' } }, { payload: {} }],
    ] as const) {
      h.upstream.controls.output = output
      const result = await c.call(tool, args)
      expect(result.error?.data.code).toBe('UPSTREAM_INVALID_RESULT')
      expect(result.result).toBeUndefined()
    }
    h.upstream.controls.output = {
      emailAddress: 'work@example.test',
      padding: 'content-limit-canary'.repeat(250_000),
    }
    const oversized = await c.call(profile, { path })
    expect(oversized.error).toBeDefined()
    expect(oversized.result).toBeUndefined()
    expect(JSON.stringify(oversized)).not.toContain('content-limit-canary')
    expect(h.upstream.calls).toHaveLength(4)
  } finally {
    await c?.client.close()
    await h.close()
  }
})

test("Gmail update requires the candidate's exact metadata URL and preserves working setup on mismatch", async ({
  installation,
}) => {
  const { gmailHarness } = await import('./gmail.js')
  const h = await gmailHarness(installation)
  try {
    const work = await h.create()
    await h.authorize(work.id)
    const current = await h.request(`connections/${work.id}`)
    const auth = h.definition.setups[0]?.authentication

    if (auth?.type !== 'oauth-code') {
      throw new Error('Missing Gmail OAuth recipe')
    }

    auth.setup.metadataEndpoint = `${h.upstream.oauth.origin}/different-metadata`
    const imported = await h.request(
      `catalog/local/import?providerId=${h.provider.providerId}&revision=${h.provider.revision}`,
      h.definition,
    )
    expect(imported.status).toBe(200)
    const input = {
      id: work.id,
      connectionRevision: current.body.revision,
      origin: 'local',
      providerId: imported.body.providerId,
      revision: imported.body.revision,
      digest: imported.body.digest,
      setupId: 'rest',
      name: work.name,
      network: 'internal',
      allowPlaintextCredentials: true,
      acknowledgeStale: false,
      account: 'unverified fixture account',
      resource: 'mailbox-wide fixture grant',
    }
    const preview = await h.request('catalog/update/preview', input)
    expect(preview.status).toBe(200)
    expect(preview.body.changes.credentialBinding).toBe(true)
    const before = h.upstream.oauth.traffic.length
    const refused = await h.request('catalog/update/prepare', {
      ...input,
      confirmation: preview.body.confirmation,
      oauthSetup: h.oauthSetup,
    })
    expect(refused.body.error.code).toBe('UPSTREAM_OAUTH_INVALID')
    expect(h.upstream.oauth.traffic).toHaveLength(before)
    const unchanged = await h.request(`connections/${work.id}/oauth`)
    expect(unchanged.body.status).toBe('ready')
    expect(unchanged.body.setup.metadataEndpoint.url).toBe(`${h.upstream.oauth.origin}/metadata`)
    const unchangedConnection = await h.request(`connections/${work.id}`)
    expect(unchangedConnection.body.revision).toBe(current.body.revision)
    expect(h.upstream.calls).toHaveLength(0)
  } finally {
    await h.close()
  }
})

test('expired seven-day Testing consent requires reconnect after consumer refresh and never starts new provider consent', async ({
  installation,
  page,
}) => {
  const { gmailHarness } = await import('./gmail.js')
  const h = await gmailHarness(installation)
  let c: Awaited<ReturnType<typeof h.consumer>> | undefined
  try {
    const work = await h.create()
    await h.authorize(work.id)
    c = await h.consumer(page, [work.id])
    const profile = await c.item(work.id, '/users/{userId}/profile')
    await installation.advanceClock(7 * 86400_000 + 1000)
    const response = await c.client.refresh(c.tokens.refresh_token, c.group.resource)
    expect(response.status).toBe(200)
    const refreshedTokens = await response.json()
    Object.assign(c.tokens, refreshedTokens)
    // Controlled provider expiry: a Testing refresh grant is now invalid.
    h.upstream.oauth.controls.tokenMode = 'invalid'
    const result = await c.call(profile, { path: { userId: 'me' } })
    expect(result.error?.data.code).toBe('CONNECTION_REAUTH_REQUIRED')
    expect(h.upstream.calls).toHaveLength(0)
    expect(
      h.upstream.oauth.traffic.filter((entry) => entry.body.get('grant_type') === 'refresh_token'),
    ).toHaveLength(1)
    expect(h.upstream.oauth.traffic.filter((entry) => entry.path === '/authorize')).toHaveLength(1)
    expect(JSON.stringify([result, h.output()])).not.toContain('secret-canary')
  } finally {
    await c?.client.close()
    await h.close()
  }
})

test('a pinned Gmail recipe rejects unreviewed scope, fixed-parameter and metadata changes before OAuth traffic', async ({
  installation,
}) => {
  const { gmailHarness, gmailScope } = await import('./gmail.js')
  const h = await gmailHarness(installation)
  try {
    const fresh = await h.create('Gmail Fresh')
    const work = await h.create()
    await h.authorize(work.id)
    const observed = await h.request(`connections/${work.id}`)
    const traffic = h.upstream.oauth.traffic.length
    for (const id of [fresh.id, work.id]) {
      const current = await h.request(`connections/${id}`)
      for (const change of [
        {
          scopes: [gmailScope, 'https://www.googleapis.com/auth/gmail.modify'],
        },
        {
          authorizationParameters: {
            ...h.oauthSetup.authorizationParameters,
            include_granted_scopes: 'true',
          },
        },
        { authorizationParameters: {} },
        { metadataEndpoint: undefined },
        {
          metadataEndpoint: {
            ...h.oauthSetup.metadataEndpoint,
            url: `${h.upstream.oauth.origin}/unreviewed-metadata`,
          },
        },
        { issuerResponseParameterSupported: false },
        { appId: 'unreviewed-binding' },
        { issuer: `${h.upstream.oauth.origin}/unreviewed-issuer` },
        {
          authorizationEndpoint: {
            ...h.oauthSetup.authorizationEndpoint,
            url: `${h.upstream.oauth.origin}/unreviewed-authorize`,
          },
        },
        {
          tokenEndpoint: {
            ...h.oauthSetup.tokenEndpoint,
            url: `${h.upstream.oauth.origin}/unreviewed-token`,
          },
        },
      ]) {
        const result = await h.request(`connections/${id}/oauth/setup`, {
          revision: current.body.revision,
          setup: { ...h.oauthSetup, ...change },
        })
        expect(result.status).not.toBe(200)
        expect(h.upstream.oauth.traffic).toHaveLength(traffic)
      }
    }
    const retained = await h.request(`connections/${work.id}/oauth`)
    expect(retained.body.status).toBe('ready')
    expect(retained.body.revision).toBe(observed.body.revision)
    expect(retained.body.setup.scopes).toEqual([gmailScope])
    const configured = await h.request(`connections/${fresh.id}/oauth/setup`, {
      revision: fresh.revision,
      setup: {
        ...h.oauthSetup,
        clientId: 'owner-client',
        clientSecret: 'owner-app-secret-canary',
      },
    })
    expect(configured.status, JSON.stringify(configured.body)).toBe(200)
    expect(configured.body.clientId).toBe('owner-client')
    expect(configured.body.setup.tokenEndpoint.network).toBe('internal')
    expect(h.upstream.oauth.traffic.slice(traffic).map((entry) => entry.path)).toEqual([
      '/metadata',
    ])
    expect(h.upstream.calls).toHaveLength(0)
  } finally {
    await h.close()
  }
})
