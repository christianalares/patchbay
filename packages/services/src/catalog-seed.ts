import { catalogOAuthPublicSetup, type ProviderDefinition } from '@patchbay/contracts'
import { calendarDefinition } from './provider-definitions/calendar.js'
import { gmailDefinition } from './provider-definitions/gmail.js'
import { gmailReadWriteSetup } from './provider-definitions/gmail-read-write.js'
import {
  googleWorkspaceDefinitions,
  googleWorkspaceWriteSetupId,
} from './provider-definitions/google-workspace.js'
import { nativeMcpDefinitions } from './provider-definitions/native-mcp.js'
import { notionDefinition } from './provider-definitions/notion.js'
import { railwayDefinition } from './provider-definitions/railway.js'
import { slackDefinition } from './provider-definitions/slack.js'
import { triggerDefinition } from './provider-definitions/trigger.js'
import { vercelDefinition } from './provider-definitions/vercel.js'
import type { ManagedGoogleProviders } from './server-configuration.js'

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

const workspaceDefinitions = catalogSeed.definitions.map((provider) => {
  if (provider.providerId === 'gmail') {
    return { ...provider, setups: [...provider.setups, gmailReadWriteSetup] }
  }
  return provider
})

const googleProviderIds = new Set(googleWorkspaceDefinitions.map(({ providerId }) => providerId))

function workspaceCatalog(managedGoogle: ManagedGoogleProviders | undefined) {
  if (!managedGoogle) {
    return workspaceDefinitions
  }

  return [
    ...workspaceDefinitions.filter(({ providerId }) => !googleProviderIds.has(providerId)),
    ...googleWorkspaceDefinitions
      .filter(({ providerId }) => managedGoogle.providers.has(providerId))
      .map((provider) => {
        return managedGoogle.writeProviders.has(provider.providerId)
          ? provider
          : {
              ...provider,
              setups: provider.setups.filter(({ id }) => id !== googleWorkspaceWriteSetupId),
            }
      }),
  ]
}

export function bundledWorkspaceOpenapi(providerId: string, setupId: string) {
  const provider = [triggerDefinition, vercelDefinition].find(
    (item) => item.providerId === providerId,
  )
  const setup = provider?.setups.find((item) => item.id === setupId)
  return provider && setup ? { name: provider.name, setup } : null
}

export function bundledWorkspaceOAuth(
  providerId: string,
  setupId: string,
  managedGoogle?: ManagedGoogleProviders,
) {
  const provider = workspaceCatalog(managedGoogle).find((item) => item.providerId === providerId)
  const setup = provider?.setups.find((item) => item.id === setupId)
  if (!provider || !setup || setup.authentication.type !== 'oauth-code') {
    return null
  }

  const oauth = catalogOAuthPublicSetup(setup)
  return oauth ? { name: provider.name, setup, oauth } : null
}

export function bundledWorkspaceProviderId(connection: {
  adapter: string
  providerName: string
  endpoint: string
  credentialType: string
  oauthBinding: { appId: string } | null
}) {
  const provider = [...workspaceDefinitions, ...googleWorkspaceDefinitions].find(
    ({ name, setups }) =>
      setups.some(({ target, authentication }) => {
        const remote = 'url' in target
        if (
          connection.adapter !== (remote ? 'remote-mcp' : 'openapi') ||
          connection.endpoint !== (remote ? target.url : target.baseUrl)
        ) {
          return false
        }

        if (authentication.type === 'oauth-code') {
          return connection.oauthBinding?.appId === authentication.setup.appId
        }

        return connection.providerName === name && connection.credentialType === authentication.type
      }),
  )

  return provider?.providerId
}

function workspacePreset(
  providerId: string,
  setup: ProviderDefinition['setups'][number],
  managedSlack: boolean,
) {
  const prerequisite =
    managedSlack && providerId === 'slack' && setup.id === 'web-api'
      ? 'Sign in to Slack to read conversations and search messages available to your Slack account.'
      : setup.guidance.prerequisites.map((step) => step.text).join(' ')
  if (setup.authentication.type === 'oauth-code') {
    return { kind: 'oauth' as const, prerequisite }
  }

  if (
    setup.profile === 'mcp-http-v1' &&
    'url' in setup.target &&
    (setup.authentication.type === 'none' || setup.authentication.type === 'bearer')
  ) {
    return {
      kind: 'mcp' as const,
      endpoint: setup.target.url,
      protocolVersion: setup.target.protocolVersion,
      credentialType: setup.authentication.type,
      prerequisite,
    }
  }
  if (bundledWorkspaceOpenapi(providerId, setup.id)) {
    return { kind: 'openapi' as const, prerequisite }
  }

  return null
}

export function bundledWorkspaceApps(managedSlack = false, managedGoogle?: ManagedGoogleProviders) {
  return workspaceCatalog(managedGoogle).map(({ providerId, name, summary, setups }) => {
    const options = setups.map((setup) => ({
      setup,
      preset: workspacePreset(providerId, setup, managedSlack),
    }))
    const selected = options.find(({ preset }) => preset !== null) ?? options[0]
    const setup = selected?.setup
    const preset = selected?.preset ?? null
    const tokenPreset = options.find(({ preset }) => preset?.kind === 'mcp')?.preset
    const write = options.find(({ setup }) => {
      return setup.id === googleWorkspaceWriteSetupId || setup.id === gmailReadWriteSetup.id
    })
    const writeSetup =
      write?.preset?.kind === 'oauth'
        ? { id: write.setup.id, prerequisite: write.preset.prerequisite }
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
      tokenPreset: tokenPreset?.kind === 'mcp' ? tokenPreset : null,
      writeSetup,
    }
  })
}
