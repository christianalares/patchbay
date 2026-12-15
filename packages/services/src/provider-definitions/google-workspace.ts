import type { BundledOAuthBinding, ProviderDefinition } from '@patchbay/contracts'
import { bundledOAuthBindingSchema, catalogOAuthPublicSetup } from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import { canonical } from '../catalog-validation.js'
import type { GoogleOAuthClient } from '../server-configuration.js'
import { upstreamReconnect } from '../upstream-oauth-secret.js'

export const googleWorkspaceIssuer = 'https://accounts.google.com'
const calendarEndpoint = 'https://calendarmcp.googleapis.com/mcp/v1self'
const calendarAppId = 'google-calendar-mcp'
const calendarTools: ReadonlySet<string> = new Set([
  'get_event',
  'list_calendars',
  'list_events',
  'search_events',
])
const documentation = [
  {
    label: 'Google Calendar MCP setup',
    url: 'https://developers.google.com/workspace/calendar/api/guides/configure-mcp-server',
  },
]

export const googleCalendarMcpSetup = {
  id: 'google-mcp',
  profile: 'mcp-http-v1',
  requires: ['mcp-2026-07-28', 'oauth-code-s256'],
  target: { url: calendarEndpoint, protocolVersion: '2026-07-28' },
  authentication: {
    type: 'oauth-code',
    setup: {
      appId: calendarAppId,
      issuer: googleWorkspaceIssuer,
      metadataEndpoint: `${googleWorkspaceIssuer}/.well-known/openid-configuration`,
      authorizationEndpoint: `${googleWorkspaceIssuer}/o/oauth2/v2/auth`,
      tokenEndpoint: 'https://oauth2.googleapis.com/token',
      resource: calendarEndpoint,
      resourceMetadataEndpoint:
        'https://calendarmcp.googleapis.com/.well-known/oauth-protected-resource/mcp/v1self',
      registration: 'preregistered',
      clientAuthMethod: 'client_secret_post',
      pkceS256: true,
      issuerResponseParameterSupported: true,
      scopes: [
        'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
        'https://www.googleapis.com/auth/calendar.events.readonly',
      ],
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
        text: 'Sign in to Google to list calendars and find events. Google Workspace policies may limit which results are available.',
        values: [],
      },
    ],
    steps: [],
    caveats: [],
    documentation,
  },
} satisfies ProviderDefinition['setups'][number]

const calendarBinding = bundledOAuthBindingSchema.parse({
  appId: calendarAppId,
  issuer: googleWorkspaceIssuer,
  resource: calendarEndpoint,
  setup: catalogOAuthPublicSetup(googleCalendarMcpSetup),
})

function authorizationBinding({
  setup: { guidance: _guidance, ...setup },
  ...binding
}: BundledOAuthBinding) {
  return canonical({ ...binding, setup })
}

const calendarAuthorizationBinding = authorizationBinding(calendarBinding)

type OAuthConnection = {
  adapter: string
  endpoint: string
  protocolVersion: string
  oauthBinding: BundledOAuthBinding | null
}

export function googleWorkspaceOAuth(connection: OAuthConnection) {
  if (connection.oauthBinding?.appId !== calendarAppId) {
    return undefined
  }

  if (
    connection.adapter !== 'remote-mcp' ||
    connection.endpoint !== calendarEndpoint ||
    connection.protocolVersion !== googleCalendarMcpSetup.target.protocolVersion ||
    authorizationBinding(connection.oauthBinding) !== calendarAuthorizationBinding
  ) {
    throw new OperationError(
      'UPSTREAM_OAUTH_INVALID',
      'The saved Google connection setup is unsupported.',
    )
  }

  return { tools: calendarTools }
}

export function googleWorkspaceClientSecret(
  connection: OAuthConnection,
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

export function matchesGoogleCalendarResourceIssuer(
  endpoint: string,
  resource: string | undefined,
  expectedIssuer: string,
  advertisedIssuer: string,
) {
  return (
    endpoint === calendarEndpoint &&
    resource === calendarEndpoint &&
    expectedIssuer === googleWorkspaceIssuer &&
    advertisedIssuer === `${googleWorkspaceIssuer}/`
  )
}
