import { defineRailway, github, postgres, preserve, project, service, volume } from 'railway/iac'
import { dashboardPort, mcpPort, railwayProject, railwayTarget, sitePort } from './targets.ts'

const region = 'europe-west4-drams3a'
const volumePath = '/var/lib/patchbay'

export default defineRailway((context) => {
  const target = railwayTarget(context.projectName, context.environment)
  const database = postgres(target.database, { region })
  database.networking = { tcpProxies: { '5432': context.isEnvironment('staging') ? {} : null } }
  const installation = volume(target.installationVolume, { region, sizeMB: 1024 })
  const source = github('christianalares/patchbay', { branch: target.branch, checkSuites: true })

  const site = service('site', {
    source,
    build: { builder: 'DOCKERFILE', dockerfilePath: 'apps/site/Dockerfile' },
    healthcheck: '/',
    replicas: { [region]: 1 },
    env: {
      PORT: String(sitePort),
      OPENPANEL_CLIENT_ID: preserve(),
      OPENPANEL_SECRET: preserve(),
    },
  })

  const patchbay = service('patchbay', {
    source,
    build: { builder: 'DOCKERFILE', dockerfilePath: 'Dockerfile' },
    start: '/opt/patchbay/railway-start.sh',
    healthcheck: '/health/ready',
    replicas: { [region]: 1 },
    volumeMounts: { [volumePath]: installation },
    env: {
      PORT: String(dashboardPort),
      PATCHBAY_PORT: String(dashboardPort),
      PATCHBAY_MCP_PORT: String(mcpPort),
      PATCHBAY_ORIGIN: `https://${target.dashboard}`,
      PATCHBAY_MCP_ORIGIN: `https://${target.mcp}`,
      PATCHBAY_READINESS_HOST: 'healthcheck.railway.app',
      DATABASE_URL: database.env.DATABASE_URL,
      AUTH_SECRET: preserve(),
      PATCHBAY_APP_OWNER_GITHUB_ID: preserve(),
      ALLOW_SIGNUP: preserve(),
      SIGNUPS_ENABLED: preserve(),
      GITHUB_CLIENT_ID: context.shared.GITHUB_CLIENT_ID,
      GITHUB_CLIENT_SECRET: context.shared.GITHUB_CLIENT_SECRET,
      PATCHBAY_SLACK_CLIENT_ID: preserve(),
      PATCHBAY_GOOGLE_CLIENT_ID: preserve(),
      PATCHBAY_GOOGLE_CLIENT_SECRET: preserve(),
      PATCHBAY_GOOGLE_PROVIDERS: preserve(),
      PATCHBAY_GOOGLE_WRITE_PROVIDERS: preserve(),
      PATCHBAY_DATABASE_URL: preserve(),
      PATCHBAY_GITHUB_CLIENT_ID: preserve(),
      PATCHBAY_GITHUB_CLIENT_SECRET: preserve(),
      PATCHBAY_DATA_DIR: `${volumePath}/installation`,
      RAILWAY_RUN_UID: '0',
    },
  })

  return project(railwayProject, { resources: [database, installation, site, patchbay] })
})
