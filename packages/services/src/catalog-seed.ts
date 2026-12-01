import { calendarDefinition } from './provider-definitions/calendar.js'
import { gmailDefinition } from './provider-definitions/gmail.js'
import { nativeMcpDefinitions } from './provider-definitions/native-mcp.js'
import { notionDefinition } from './provider-definitions/notion.js'
import { railwayDefinition } from './provider-definitions/railway.js'
import { slackDefinition } from './provider-definitions/slack.js'
import { triggerDefinition } from './provider-definitions/trigger.js'
import { vercelDefinition } from './provider-definitions/vercel.js'

// Release-owned data; each definition passes the ordinary bounded catalog adapter.
export const catalogSeed = {
  release: '0.1.0',
  definitions: [
    notionDefinition,
    gmailDefinition,
    calendarDefinition,
    ...nativeMcpDefinitions,
    railwayDefinition,
    slackDefinition,
    triggerDefinition,
    vercelDefinition,
  ],
}

// PostgreSQL can create static HTTPS MCP Connections from these release recipes.
export function bundledWorkspaceApps() {
  return catalogSeed.definitions.map(({ providerId, name, summary, setups }) => {
    const setup = setups[0]
    const preset =
      setup &&
      setup.profile === 'mcp-http-v1' &&
      'url' in setup.target &&
      (setup.authentication.type === 'none' || setup.authentication.type === 'bearer')
        ? {
            endpoint: setup.target.url,
            protocolVersion: setup.target.protocolVersion,
            credentialType: setup.authentication.type,
            prerequisite: setup.guidance.prerequisites.map((step) => step.text).join(' '),
          }
        : null
    return {
      origin: 'bundled',
      providerId,
      name,
      summary,
      setupId: setup?.id ?? '',
      available: !!preset,
      profile: setup?.profile,
      authentication: setup?.authentication.type,
      multipleSetups: false,
      preset,
    }
  })
}
