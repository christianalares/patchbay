import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import type { BrowserContext } from '@playwright/test'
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
    environment: {
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --import ${preloader}`,
      PATCHBAY_TEST_GITHUB_ORIGIN: upstream,
      PATCHBAY_GITHUB_CLIENT_ID: clientId,
      PATCHBAY_GITHUB_CLIENT_SECRET: clientSecret,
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
