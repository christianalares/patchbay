import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { githubAuthorizationSchema } from '@patchbay/contracts'
import { type BrowserContext, type Page, request } from '@playwright/test'
import { clientId, clientSecret, githubServer } from './fixtures/github-server.js'
import { expect } from './installation.js'

export { operator } from './fixtures/github-server.js'

export const friend = {
  id: 456,
  login: 'friend',
  email: 'friend@example.test',
}

export function githubBrowserFixture(upstream: string) {
  async function authorize(url: URL) {
    expect(url.origin).toBe('https://github.com')
    expect(url.pathname).toBe('/login/oauth/authorize')
    const endpoint = new URL(url.pathname + url.search, upstream)
    const response = await fetch(endpoint, { redirect: 'manual' })
    expect(response.status).toBe(302)

    return response
  }

  return {
    authorize,
    async intercept(context: BrowserContext) {
      await context.route('https://github.com/**', async (route) => {
        const url = new URL(route.request().url())
        const response = await authorize(url)
        await route.fulfill({
          status: response.status,
          headers: Object.fromEntries(response.headers),
          body: '',
        })
      })
    },
  }
}

export async function githubFixture(origin: string) {
  const fixture = githubServer(origin)
  const { server } = fixture
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()

  if (!address || typeof address === 'string') {
    throw new Error('Expected a GitHub fixture listener.')
  }

  const upstream = `http://127.0.0.1:${address.port}`
  const preloader = fileURLToPath(new URL('./fixtures/github-transport.mjs', import.meta.url))

  return {
    ...githubBrowserFixture(upstream),
    async registerSelected(owner?: Page, email?: string) {
      const headers = { Origin: origin, 'X-Patchbay-Request': '1' }
      let invitationId: string | undefined
      if (owner && email) {
        const admitted = await owner.request.post(`${origin}/api/identity/account-invitations`, {
          headers,
          data: { email },
        })
        expect(admitted.ok(), await admitted.text()).toBe(true)
        invitationId = (await admitted.json()).invitationId
      }
      const session = await request.newContext({ ignoreHTTPSErrors: true })
      try {
        const operation = invitationId ? 'invitation' : 'login'
        const started = await session.post(`${origin}/api/identity/${operation}`, {
          headers,
          data: invitationId ? { invitationId } : {},
        })
        const { url } = githubAuthorizationSchema.parse(await started.json())
        const authorized = await githubBrowserFixture(upstream).authorize(new URL(url))
        const callback = authorized.headers.get('location')
        if (!callback) {
          throw new Error('Missing GitHub callback.')
        }
        const signedIn = await session.get(callback, { maxRedirects: 0 })
        expect(signedIn.headers().location).toBe('/connections')
      } finally {
        await session.dispose()
      }
    },
    environment: {
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --import ${preloader}`,
      PATCHBAY_TEST_GITHUB_ORIGIN: upstream,
      GITHUB_CLIENT_ID: clientId,
      GITHUB_CLIENT_SECRET: clientSecret,
    },
    select: fixture.select,
    get tokenExchanges() {
      return fixture.tokenExchanges
    },
    async close() {
      server.closeAllConnections()
      server.close()
      await once(server, 'close')
    },
  }
}

export async function finishWorkspaceInvitation(page: Page, workspace: string) {
  const accept = page.getByRole('button', { name: 'Accept invitation' })
  await Promise.race([accept.waitFor(), page.waitForURL(workspace)])
  if (await accept.isVisible()) {
    await accept.click()
  }
  await expect(page).toHaveURL(workspace)
}
