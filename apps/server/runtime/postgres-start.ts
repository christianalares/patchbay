import { createServer } from 'node:http'
import { getRequestListener } from '@hono/node-server'
import {
  botTokenPrefix,
  openPostgresInstallation,
  readSlackClientId,
  storageCapabilityUnavailable,
} from '@patchbay/services'
import { createClientGrantAdapter } from './client-grant-adapter.js'
import { createCollaborativeAdapter } from './collaborative-adapter.js'
import {
  githubConfigurationRequired,
  readCollaborativeConfiguration,
  type readConfiguration,
} from './configuration.js'
import { createConsumerAdapter } from './consumer-adapter.js'
import { createConsumerResource, isConsumerIssuerMetadata } from './consumer-resource.js'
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
import { assertCanonicalHost, assertRequestHost } from './request-host.js'
import { createPostgresUpstreamOAuthAdapter } from './upstream-oauth-adapter.js'
import { createWorkspaceConnectionAdapter } from './workspace-connection-adapter.js'

export async function startPostgres(
  config: Awaited<ReturnType<typeof readConfiguration>>,
  postgres: Extract<typeof config.storage, { kind: 'postgresql' }>,
) {
  if (config.publicIngress || config.devCatalog || config.devUpstreamOAuth) {
    throw storageCapabilityUnavailable()
  }

  const github = readCollaborativeConfiguration(config, process.env, true)
  const slackClientId = readSlackClientId(process.env)
  const installation = await openPostgresInstallation(
    config.dataDir,
    postgres.connectionString,
    'initialize',
    postgres.key,
    'serve',
    slackClientId,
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
    const privateBotResource =
      config.humanMcp &&
      createConsumerResource(installation, config, {
        kind: 'private-bot',
        assertCanonicalHost(headers, rawHeaders, origin = config.origin) {
          assertCanonicalHost(origin, headers, rawHeaders)
        },
      })
    const consumer = await createConsumerAdapter(
      installation,
      config,
      {
        assertRequestHost,
        assertCanonicalHost(headers, rawHeaders, origin = config.origin) {
          assertCanonicalHost(origin, headers, rawHeaders)
        },
        async authorizeManagement() {
          throw storageCapabilityUnavailable()
        },
      },
      { kind: 'personal', service: installation.userClients, identity, cookieSuffix: '_personal' },
    )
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
            bots: installation.bots,
            botConnectionGrants: installation.botConnectionGrants,
            userClients: installation.userClients,
          },
        }),
        installationStatus,
        operatorRecoveryAvailable: false,
        providerIntegrations: false,
        workspaceCapabilities: { administration: false, bots: true, toolClassification: false },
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
          !config.humanMcp || isConsumerIssuerMetadata(c.req.path)
            ? consumer.fetch
            : c.req
                  .header('authorization')
                  ?.match(/^Bearer (\S+)$/i)?.[1]
                  ?.startsWith(botTokenPrefix)
              ? privateBotResource
              : undefined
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
            /^\/workspaces\/[^/]+(?:\/invite|\/connections(?:\/.*)?|\/bots\/[^/]+)?$/.test(path)))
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
