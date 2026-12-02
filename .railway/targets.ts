export const railwayProject = 'patchbay'
export const sitePort = 3000
export const dashboardPort = 7331
export const mcpPort = 4000

const targets = {
  staging: {
    branch: 'staging',
    site: 'staging.patchbay.dev',
    dashboard: 'staging.app.patchbay.dev',
    mcp: 'staging.mcp.patchbay.dev',
    database: 'postgres-staging',
    installationVolume: 'patchbay-installation-staging',
  },
  production: {
    branch: 'main',
    site: 'patchbay.dev',
    dashboard: 'app.patchbay.dev',
    mcp: 'mcp.patchbay.dev',
    database: 'postgres-production',
    installationVolume: 'patchbay-installation-production',
  },
}

export function railwayTarget(projectName: string | undefined, environment: string | undefined) {
  if (
    projectName !== railwayProject ||
    (environment !== 'staging' && environment !== 'production')
  ) {
    throw new Error('Select staging or production in the patchbay Railway project.')
  }

  return targets[environment]
}
