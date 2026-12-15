import { createServer } from 'node:http'
import { getRequestListener } from '@hono/node-server'
import {
  openPostgresInstallation,
  readGoogleOAuthClient,
  readSlackClientId,
} from '@patchbay/services'
import { createClientGrantAdapter } from './client-grant-adapter.js'
import { createCollaborativeAdapter } from './collaborative-adapter.js'
import {
  githubConfigurationRequired,
  readCollaborativeConfiguration,
  type readConfiguration,
} from './configuration.js'
import { createConsumerAdapter } from './consumer-adapter.js'
import { isConsumerIssuerMetadata } from './consumer-resource.js'
import {
  createDashboardApp,
  isCollaborativeDashboardPage,
  limitDashboardBody,
  loadDashboard,
  protectCollaborativeDashboard,
  publicDashboard,
} from './dashboard-runtime.js'
import { createHumanMcpListener } from './human-mcp-listener.js'
import { reportReady, runListeners } from './listeners.js'
import { createPostgresUpstreamOAuthAdapter } from './upstream-oauth-adapter.js'
import { createWorkspaceConnectionAdapter } from './workspace-connection-adapter.js'

export async function startPostgres(config: Awaited<ReturnType<typeof readConfiguration>>) {
  const github = readCollaborativeConfiguration(config, process.env, true)
  const slackClientId = readSlackClientId(process.env)
  const googleOAuthClient = readGoogleOAuthClient(process.env)
  const installation = await openPostgresInstallation(
    config.storage.connectionString,
    config.storage.key,
    'initialize',
    'serve',
    slackClientId,
    googleOAuthClient,
  )

  try {
    if (!github) {
      const status = await installation.getStatus()
      if (status.setup !== 'required') {
        throw githubConfigurationRequired()
      }
    }

    const identity = github ? installation.authenticateCollaborative(github) : null
    const mcpEnabled = config.origin.startsWith('https:') || config.devConsumerOAuth
    const consumer = await createConsumerAdapter(installation, config, identity)
    if (config.devConsumerOAuth) {
      process.stderr.write('Consumer OAuth loopback development mode enabled.\n')
    }
    const installationStatus = () => installation.getStatus(identity?.signupsEnabled)
    const dashboard = await loadDashboard(
      {
        identity,
        ...(identity && {
          workspaceServices: {
            identity,
            connections: installation.connections,
            recentActivity: installation.tools.recentActivity,
            memberConnectionGrants: installation.memberConnectionGrants,
            userClients: installation.userClients,
            skills: installation.skills,
          },
        }),
        installationStatus,
        operatorRecoveryAvailable: false,
        providerIntegrations: true,
        workspaceCapabilities: { administration: false, toolClassification: false },
        consumerOrigin: config.origin,
      },
      () => config.origin,
    )
    let ready = false
    const isReady = () => ready && !installation.ownershipLost.aborted
    const app = createDashboardApp()
    protectCollaborativeDashboard(app, config.origin, config.readinessHost)
    app.use(async (c, next) => {
      if (c.req.path !== '/health/ready' && !isReady()) {
        return c.json({ ready: false }, 503)
      }

      await next()
    })
    app.use(async (c, next) => {
      if (mcpEnabled) {
        const request = c.env.incoming
        const fetchResource =
          !config.humanMcp || isConsumerIssuerMetadata(c.req.path) ? consumer.fetch : undefined
        const response = await fetchResource?.(
          c.req.raw,
          request.rawHeaders,
          request.socket.remoteAddress,
          request.url?.split('?')[0],
        )
        if (response) {
          return response
        }
      }
      await next()
    })
    if (identity) {
      app.route('/', createClientGrantAdapter(installation.userClients, identity, config.origin))
    }
    app.use(limitDashboardBody)
    if (identity) {
      app.route('/', createCollaborativeAdapter(identity, config.origin))
      app.route('/', createWorkspaceConnectionAdapter(installation, identity, config.origin))
      app.route('/', createPostgresUpstreamOAuthAdapter(installation, identity, config.origin))
    }
    app.route('/', publicDashboard(installationStatus, isReady))
    app.all('*', (c) => {
      const path = c.req.path.replace(/\/$/, '') || '/'

      if (
        path.startsWith('/_serverFn/') ||
        (c.req.method === 'GET' &&
          (isCollaborativeDashboardPage(path) ||
            (identity?.signupsEnabled !== undefined &&
              ['/recovery', '/recovery/confirm'].includes(path)) ||
            /^\/invitations\/[^/]+$/.test(path) ||
            /^\/workspaces\/[^/]+(?:\/invite|\/connections(?:\/.*)?)?$/.test(path)))
      ) {
        return dashboard(c)
      }

      return c.notFound()
    })

    const listener = getRequestListener(app.fetch)
    const server = createServer((request, response) => {
      if (!mcpEnabled || !isReady()) {
        return listener(request, response)
      }

      void consumer.node(request, response).then((handled) => {
        if (!handled) {
          return listener(request, response)
        }
      })
    })
    // Canonical Host validation must see the complete raw header list.
    server.maxHeadersCount = 0
    const humanMcp = config.humanMcp && {
      server: createHumanMcpListener(consumer.fetch, isReady),
      port: config.humanMcp.port,
      host: config.host,
      portOption: '--mcp-port',
    }
    await runListeners(
      [
        ...(humanMcp ? [humanMcp] : []),
        {
          server,
          port: config.port,
          host: config.host,
          portOption: '--port',
        },
      ],
      {
        ownershipLost: installation.ownershipLost,
        async ready() {
          await installation.recordOrigin(config.origin)
          installation.ownershipLost.throwIfAborted()
          await reportReady()
          ready = true
        },
        stop() {
          ready = false
          installation.work.stop()
          installation.tools.closeAdmission()
          installation.connections.stop()
        },
        abort() {
          installation.tools.abortAll()
        },
      },
    )
  } finally {
    await installation.close()
  }
}
