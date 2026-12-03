import { once } from 'node:events'
import { createServer, type IncomingHttpHeaders } from 'node:http'
import { oauthProviderHarness } from './oauth-provider.js'
import { upstreamOAuthFixture } from './upstream-oauth.js'

export async function slackUserOAuthFixture(publicOrigin?: 'https://slack.com') {
  const oauth = await upstreamOAuthFixture(false, publicOrigin)
  oauth.controls.scope =
    'channels:read,groups:read,im:read,mpim:read,channels:history,groups:history,im:history,mpim:history,search:read,users:read'
  oauth.controls.tokenShape = 'slack-rfc'
  oauth.controls.uniqueTokens = true
  oauth.controls.iss = false
  oauth.controls.expiresIn = 120
  if (publicOrigin) {
    oauth.controls.authorizationPath = '/oauth/v2_user/authorize'
  }

  return oauth
}

export async function slackWebApiFixture() {
  const oauth = await slackUserOAuthFixture()
  const calls: {
    url: string
    method: string
    headers: IncomingHttpHeaders
    account: string | undefined
  }[] = []
  const controls = { status: 200, lost: false, output: undefined as unknown }
  const server = createServer((request, response) => {
    const account = oauth.accessTokens.get(
      (request.headers.authorization ?? '').replace(/^Bearer /, ''),
    )
    calls.push({
      url: request.url ?? '',
      method: request.method ?? '',
      headers: request.headers,
      account,
    })

    if (controls.lost) {
      response.destroy()

      return
    }

    const url = new URL(request.url ?? '', 'http://fixture.invalid')
    const status = account ? controls.status : 401
    let output: unknown = controls.output
    if (status !== 200) {
      output = { ok: false, error: 'slack-error-content-canary' }
    } else if (output === undefined) {
      switch (url.pathname) {
        case '/api/auth.test':
          output = {
            ok: true,
            team: account,
            team_id: `T${account}`,
            user_id: `U${account}`,
          }
          break
        case '/api/conversations.list':
          output = {
            ok: true,
            channels: [{ id: 'D123', is_im: true }],
            response_metadata: { next_cursor: 'next + page' },
          }
          break
        case '/api/search.messages':
          output = {
            ok: true,
            messages: { matches: [{ text: `${account} search result` }] },
          }
          break
        case '/api/users.info':
          output = {
            ok: true,
            user: { id: url.searchParams.get('user'), name: account },
          }
          break
        default:
          output = {
            ok: true,
            messages: [{ ts: '1730000000.000001', text: `${account} DM content` }],
            has_more: true,
          }
      }
    }
    response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(output))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()

  if (!address || typeof address === 'string') {
    throw new Error('Missing fixture listener')
  }

  return {
    oauth,
    calls,
    controls,
    endpoint: `http://127.0.0.1:${address.port}/api`,
    async close() {
      server.closeAllConnections()
      server.close()
      await once(server, 'close')
      await oauth.close()
    },
  }
}

export function slackWebApiHarness(installation: Parameters<typeof oauthProviderHarness>[0]) {
  return oauthProviderHarness(
    installation,
    'slack',
    'Slack',
    'fixture workspace',
    slackWebApiFixture,
  )
}
