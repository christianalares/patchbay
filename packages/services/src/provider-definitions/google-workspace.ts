import type { BundledOAuthBinding, ProviderDefinition } from '@patchbay/contracts'
import { bundledOAuthBindingSchema, catalogOAuthPublicSetup } from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import { canonical } from '../catalog-validation.js'
import type { GoogleOAuthClient } from '../server-configuration.js'
import { upstreamReconnect } from '../upstream-oauth-secret.js'

const issuer = 'https://accounts.google.com'
const protocolVersion = '2026-07-28'
const managedAppPrefix = 'google-workspace-'

function authorizationBinding({
  setup: { guidance: _guidance, ...setup },
  ...binding
}: BundledOAuthBinding) {
  return canonical({ ...binding, setup })
}

function googleWorkspaceProvider(input: {
  providerId: string
  name: string
  api: string
  summary: string
  scopes: string[]
  tools: string[]
  documentation: string
}) {
  const origin = `https://${input.api}mcp.googleapis.com`
  const endpoint = `${origin}/mcp/v1self`
  const appId = `${managedAppPrefix}${input.api}-read-v1`
  const documentation = [{ label: `${input.name} MCP setup`, url: input.documentation }]
  const setup = {
    id: 'google-mcp',
    profile: 'mcp-http-v1',
    requires: ['mcp-2026-07-28', 'oauth-code-s256'],
    target: { url: endpoint, protocolVersion },
    authentication: {
      type: 'oauth-code',
      setup: {
        appId,
        issuer,
        metadataEndpoint: `${issuer}/.well-known/openid-configuration`,
        authorizationEndpoint: `${issuer}/o/oauth2/v2/auth`,
        tokenEndpoint: 'https://oauth2.googleapis.com/token',
        resource: endpoint,
        resourceMetadataEndpoint: `${origin}/.well-known/oauth-protected-resource/mcp/v1self`,
        registration: 'preregistered',
        clientAuthMethod: 'client_secret_post',
        pkceS256: true,
        issuerResponseParameterSupported: true,
        scopes: input.scopes.map((scope) => `https://www.googleapis.com/auth/${scope}`),
        authorizationParameters: {
          access_type: 'offline',
          prompt: 'consent select_account',
          include_granted_scopes: 'false',
        },
        ignoredCallbackParameters: ['authuser', 'scope', 'prompt'],
      },
    },
    guidance: {
      prerequisites: [
        {
          id: 'google-account',
          text: 'Sign in with the intended Google account. Clients you grant access can receive Google data from this Connection. Google Workspace policies may limit some results.',
          values: [],
        },
      ],
      steps: [],
      caveats: [],
      documentation,
    },
  } satisfies ProviderDefinition['setups'][number]
  const definition: ProviderDefinition = {
    schemaVersion: 1,
    providerId: input.providerId,
    name: input.name,
    summary: input.summary,
    revision: 1,
    documentation,
    setups: [setup],
  }
  const binding = bundledOAuthBindingSchema.parse({
    appId,
    issuer,
    resource: endpoint,
    setup: catalogOAuthPublicSetup(setup),
  })
  const tools: ReadonlySet<string> = new Set(input.tools)

  return { definition, binding, endpoint, appId, tools }
}

const profiles = [
  googleWorkspaceProvider({
    providerId: 'calendar',
    name: 'Calendar',
    api: 'calendar',
    summary: 'List Google calendars and find events with your Google account.',
    scopes: ['calendar.calendarlist.readonly', 'calendar.events.readonly'],
    tools: ['get_event', 'list_calendars', 'list_events', 'search_events'],
    documentation:
      'https://developers.google.com/workspace/calendar/api/guides/configure-mcp-server',
  }),
  googleWorkspaceProvider({
    providerId: 'gmail',
    name: 'Gmail',
    api: 'gmail',
    summary: 'Search Gmail conversations, read messages, and list labels.',
    scopes: ['gmail.readonly'],
    tools: ['get_message', 'get_thread', 'list_labels', 'search_threads'],
    documentation: 'https://developers.google.com/workspace/gmail/api/guides/configure-mcp-server',
  }),
  googleWorkspaceProvider({
    providerId: 'google-drive',
    name: 'Google Drive',
    api: 'drive',
    summary: 'Find Google Drive files and read their metadata and contents.',
    scopes: ['drive.readonly'],
    tools: ['get_file_metadata', 'read_file_content', 'search_files'],
    documentation: 'https://developers.google.com/workspace/drive/api/guides/configure-mcp-server',
  }),
  googleWorkspaceProvider({
    providerId: 'google-docs',
    name: 'Google Docs',
    api: 'docs',
    summary: 'Read Google Docs text and document structure from a document ID.',
    scopes: ['documents.readonly'],
    tools: ['read_doc'],
    documentation: 'https://developers.google.com/workspace/docs/api/guides/configure-mcp-server',
  }),
  googleWorkspaceProvider({
    providerId: 'google-sheets',
    name: 'Google Sheets',
    api: 'sheets',
    summary: 'Read spreadsheet metadata, worksheets, and cell ranges.',
    scopes: ['spreadsheets.readonly'],
    tools: ['get_spreadsheet', 'get_values'],
    documentation: 'https://developers.google.com/workspace/sheets/api/guides/configure-mcp-server',
  }),
]

export const googleWorkspaceDefinitions = profiles.map(({ definition }) => definition)
const recipes = new Map(
  profiles.map(({ appId, binding, endpoint, tools }) => {
    return [appId, { binding: authorizationBinding(binding), endpoint, tools }]
  }),
)

// Keep published recipes with their original app ID, endpoints, scopes and tools.
export function googleWorkspaceOAuth(connection: {
  adapter: string
  endpoint: string
  protocolVersion: string
  oauthBinding: BundledOAuthBinding | null
}) {
  const binding = connection.oauthBinding
  if (!binding?.appId.startsWith(managedAppPrefix)) {
    return undefined
  }

  const recipe = recipes.get(binding.appId)
  if (
    !recipe ||
    connection.adapter !== 'remote-mcp' ||
    connection.endpoint !== recipe.endpoint ||
    connection.protocolVersion !== protocolVersion ||
    authorizationBinding(binding) !== recipe.binding
  ) {
    throw new OperationError(
      'UPSTREAM_OAUTH_INVALID',
      'The saved Google Connection setup is unsupported.',
    )
  }

  return { tools: recipe.tools }
}

export function googleWorkspaceClientSecret(
  connection: Parameters<typeof googleWorkspaceOAuth>[0],
  configuration: GoogleOAuthClient | undefined,
  clientId: string,
) {
  if (!googleWorkspaceOAuth(connection)) {
    return undefined
  }

  if (configuration?.clientId !== clientId) {
    throw upstreamReconnect()
  }

  return configuration.clientSecret
}

export function matchesGoogleWorkspaceResourceIssuer(
  endpoint: string,
  resource: string | undefined,
  expectedIssuer: string,
  advertisedIssuer: string,
) {
  return (
    resource === endpoint &&
    profiles.some((profile) => profile.endpoint === endpoint) &&
    expectedIssuer === issuer &&
    advertisedIssuer === `${issuer}/`
  )
}
