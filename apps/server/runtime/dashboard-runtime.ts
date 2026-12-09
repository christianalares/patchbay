import { fileURLToPath } from 'node:url'
import type { HttpBindings } from '@hono/node-server'
import { getConnInfo } from '@hono/node-server/conninfo'
import { serveStatic } from '@hono/node-server/serve-static'
import type { Register } from '@tanstack/react-router'
import { type Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type {} from '../src/request-context.js'
import { ownerFailure, ownerFailureStatus } from './owner-failure.js'
import { assertCanonicalHost, assertRequestHost } from './request-host.js'

type RequestContext = Register['server']['requestContext']
export type DashboardContext = Context<{ Bindings: HttpBindings }>

export async function loadDashboard(
  context: Omit<RequestContext, 'peer' | 'origin'>,
  requestOrigin: (headers: Headers) => string,
) {
  const entryUrl = new URL('../server/server.js', import.meta.url)
  const {
    default: entry,
  }: { default: typeof import('@tanstack/react-start/server-entry').default } = await import(
    entryUrl.href
  )

  return (c: DashboardContext) => {
    return entry.fetch(c.req.raw, {
      context: {
        ...context,
        origin: requestOrigin(c.req.raw.headers),
        peer: getConnInfo(c).remote.address ?? 'unknown',
      },
    })
  }
}

const collaborativeDashboardPages = [
  '/',
  '/login',
  '/setup',
  '/setup/confirm',
  '/profile',
  '/connections',
  '/connections/patchbay',
  '/connections/patchbay/tools',
  '/connections/new',
  '/connections/new/destination',
  '/skills',
  '/activity',
  '/workspaces',
  '/clients',
]

export function isCollaborativeDashboardPage(path: string) {
  return (
    collaborativeDashboardPages.includes(path) ||
    /^\/skills\/[0-9a-fA-F-]{36}$/.test(path) ||
    /^\/clients\/[A-Za-z0-9_-]{1,256}\/access$/.test(path)
  )
}

export function createDashboardApp() {
  const app = new Hono<{ Bindings: HttpBindings }>()
  app.onError((error, c) => {
    const failure = ownerFailure(error)
    const status = ownerFailureStatus(failure.code)
    if (failure.retryAfterSeconds) {
      c.header('Retry-After', String(failure.retryAfterSeconds))
    }
    c.header('Cache-Control', 'no-store')

    return c.req.path.startsWith('/api/auth/')
      ? c.json({ code: failure.code, message: failure.message }, status)
      : c.json({ error: { code: failure.code, message: failure.message } }, status)
  })

  return app
}

export function protectCollaborativeDashboard(
  app: ReturnType<typeof createDashboardApp>,
  origin: string,
  readinessHost?: string,
) {
  app.use(async (c, next) => {
    const { headers } = c.req.raw
    const { rawHeaders } = c.env.incoming
    const isReadinessProbe =
      readinessHost !== undefined &&
      c.req.method === 'GET' &&
      c.req.path === '/health/ready' &&
      assertRequestHost(headers, rawHeaders).toLowerCase() === readinessHost

    if (!isReadinessProbe) {
      assertCanonicalHost(origin, headers, rawHeaders)
    }

    await next()
    if (!c.req.path.startsWith('/assets/')) {
      c.header('Cache-Control', c.req.path === '/mcp' ? 'private, no-store' : 'no-store')
      c.header('Referrer-Policy', 'no-referrer')
    }
  })
}

export const limitDashboardBody = bodyLimit({
  maxSize: 16_384,
  onError: (c) => {
    return c.json(
      { error: { code: 'INPUT_TOO_LARGE', message: 'Use a request under 16 KiB.' } },
      413,
    )
  },
})

export function publicDashboard(
  installationStatus: RequestContext['installationStatus'],
  ready = () => true,
) {
  const app = new Hono<{ Bindings: HttpBindings }>()
  app.get('/health/ready', (c) => {
    const current = ready()

    return c.json({ ready: current }, current ? 200 : 503)
  })
  app.get('/api/installation/status', async (c) => {
    c.header('Cache-Control', 'no-store')

    return c.json(await installationStatus())
  })
  app.use('/assets/*', serveStatic({ root: fileURLToPath(new URL('../client', import.meta.url)) }))

  return app
}
