import { createServer } from 'node:http'
import { getRequestListener } from '@hono/node-server'
import { openPostgresInstallation, storageCapabilityUnavailable } from '@patchbay/services'
import { createCollaborativeAdapter } from './collaborative-adapter.js'
import { readCollaborativeConfiguration, type readConfiguration } from './configuration.js'
import {
  createDashboardApp,
  limitDashboardBody,
  loadDashboard,
  protectCollaborativeDashboard,
  publicDashboard,
} from './dashboard-runtime.js'
import { reportReady, runListeners } from './listeners.js'

export async function startPostgres(
  config: Awaited<ReturnType<typeof readConfiguration>>,
  connectionString: string,
) {
  if (
    config.humanMcp ||
    config.publicIngress ||
    config.devCatalog ||
    config.devUpstreamOAuth ||
    config.devConsumerOAuth
  ) {
    throw storageCapabilityUnavailable()
  }

  const github = readCollaborativeConfiguration(config, process.env)
  const installation = await openPostgresInstallation(
    config.dataDir,
    connectionString,
    'initialize',
  )
  try {
    const identity = github ? installation.authenticateCollaborative(github) : null
    const dashboard = await loadDashboard(
      {
        identity,
        installationStatus: installation.getStatus,
        requireSqlite() {
          throw storageCapabilityUnavailable()
        },
        consumerOrigin: config.origin,
        publicConsumer: undefined,
        upstreamOAuthDevelopment: false,
      },
      () => config.origin,
    )
    let ready = false
    const app = createDashboardApp()
    protectCollaborativeDashboard(app, config.origin)
    app.use(limitDashboardBody)
    if (identity) {
      app.route('/', createCollaborativeAdapter(identity, config.origin))
    }
    app.route(
      '/',
      publicDashboard(installation.getStatus, () => ready && !installation.ownershipLost.aborted),
    )
    app.all('*', (c) => {
      const path = c.req.path.replace(/\/$/, '') || '/'

      if (
        path.startsWith('/_serverFn/') ||
        (c.req.method === 'GET' &&
          (['/', '/login', '/setup', '/setup/confirm', '/workspaces'].includes(path) ||
            /^\/workspaces\/[^/]+$/.test(path)))
      ) {
        return dashboard(c)
      }

      return c.notFound()
    })

    await runListeners(
      [
        {
          server: createServer(getRequestListener(app.fetch)),
          port: config.port,
          host: config.host,
          portOption: '--port',
        },
      ],
      {
        ownershipLost: installation.ownershipLost,
        async ready() {
          await installation.recordOrigin(config.origin)
          await reportReady()
          ready = true
        },
        stop() {
          ready = false
        },
      },
    )
  } finally {
    await installation.close()
  }
}
