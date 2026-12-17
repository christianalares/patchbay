import type { BundledOAuthBinding, ProviderDefinition } from '@patchbay/contracts'
import { bundledOAuthBindingSchema, catalogOAuthPublicSetup } from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import { canonical } from '../catalog-validation.js'
import type { GoogleOAuthClient } from '../server-configuration.js'
import { upstreamReconnect } from '../upstream-oauth-secret.js'

const issuer = 'https://accounts.google.com'
const defaultProtocolVersion = '2026-07-28'
const managedAppPrefix = 'google-workspace-'
export const googleWorkspaceWriteSetupId = 'google-mcp-read-write'

function authorizationBinding({
  setup: { guidance: _guidance, ...setup },
  ...binding
}: BundledOAuthBinding) {
  return canonical({ ...binding, setup })
}

type GoogleWorkspaceRecipe = {
  scopes: string[]
  tools: string[]
}

type GoogleWorkspaceProvider = GoogleWorkspaceRecipe & {
  providerId: string
  name: string
  api: string
  summary: string
  documentation: string
  endpoint?: string
  protocolVersion?: '2025-11-25'
  write?: GoogleWorkspaceRecipe & { description: string }
}

function googleWorkspaceSetup(
  input: GoogleWorkspaceProvider,
  write: GoogleWorkspaceProvider['write'],
  documentation: ProviderDefinition['documentation'],
) {
  const endpoint = input.endpoint ?? `https://${input.api}mcp.googleapis.com/mcp/v1self`
  const target = new URL(endpoint)
  const protocolVersion = input.protocolVersion ?? defaultProtocolVersion
  const appId = `${managedAppPrefix}${input.api}-${write ? 'write' : 'read'}-v1`
  const signIn =
    'Sign in with the intended Google account. Clients you grant access can receive Google data from this Connection. Google Workspace policies may limit some results.'
  const setup = {
    id: write ? googleWorkspaceWriteSetupId : 'google-mcp',
    profile: 'mcp-http-v1',
    requires: [`mcp-${protocolVersion}`, 'oauth-code-s256'],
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
        resourceMetadataEndpoint: `${target.origin}/.well-known/oauth-protected-resource${target.pathname}`,
        registration: 'preregistered',
        clientAuthMethod: 'client_secret_post',
        pkceS256: true,
        issuerResponseParameterSupported: true,
        scopes: (write?.scopes ?? input.scopes).map(
          (scope) => `https://www.googleapis.com/auth/${scope}`,
        ),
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
          text: write ? `${write.description} ${signIn}` : signIn,
          values: [],
        },
      ],
      steps: [],
      caveats: [],
      documentation,
    },
  } satisfies ProviderDefinition['setups'][number]
  const binding = bundledOAuthBindingSchema.parse({
    appId,
    issuer,
    resource: endpoint,
    setup: catalogOAuthPublicSetup(setup),
  })
  const tools: ReadonlySet<string> = new Set([...input.tools, ...(write?.tools ?? [])])

  const accessSummary = write ? `${input.summary} ${write.description}` : input.summary

  return { setup, binding, endpoint, appId, tools, accessSummary }
}

function googleWorkspaceProvider(input: GoogleWorkspaceProvider) {
  const documentation = [{ label: `${input.name} MCP setup`, url: input.documentation }]
  const profiles = [googleWorkspaceSetup(input, undefined, documentation)]

  if (input.write) {
    profiles.push(googleWorkspaceSetup(input, input.write, documentation))
  }

  const definition: ProviderDefinition = {
    schemaVersion: 1,
    providerId: input.providerId,
    name: input.name,
    summary: input.summary,
    revision: 1,
    documentation,
    setups: profiles.map(({ setup }) => setup),
  }

  return { definition, profiles }
}

const providers = [
  googleWorkspaceProvider({
    providerId: 'calendar',
    name: 'Calendar',
    api: 'calendar',
    summary: 'List Google calendars and find events with your Google account.',
    scopes: ['calendar.calendarlist.readonly', 'calendar.events.readonly'],
    tools: ['get_event', 'list_calendars', 'list_events', 'search_events'],
    write: {
      scopes: ['calendar.calendarlist.readonly', 'calendar.events'],
      tools: ['create_event', 'update_event', 'respond_to_event'],
      description: 'Create and edit events, and respond to invitations.',
    },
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
    write: {
      scopes: ['gmail.modify'],
      tools: [
        'create_draft',
        'get_draft',
        'list_drafts',
        'update_draft',
        'label_message',
        'label_thread',
        'unlabel_message',
        'unlabel_thread',
      ],
      description:
        'Create and edit drafts, label messages, and archive threads. Sending mail requires a separate Google approval flow.',
    },
    documentation: 'https://developers.google.com/workspace/gmail/api/guides/configure-mcp-server',
  }),
  googleWorkspaceProvider({
    providerId: 'google-drive',
    name: 'Google Drive',
    api: 'drive',
    summary: 'Find Google Drive files and read their metadata and contents.',
    scopes: ['drive.readonly'],
    tools: ['get_file_metadata', 'read_file_content', 'search_files'],
    write: {
      scopes: ['drive.readonly', 'drive.file'],
      tools: ['copy_file', 'create_file', 'update_file'],
      description:
        'Create files and update or copy files available to this app under Google Drive’s file permissions.',
    },
    documentation: 'https://developers.google.com/workspace/drive/api/guides/configure-mcp-server',
  }),
  googleWorkspaceProvider({
    providerId: 'google-docs',
    name: 'Google Docs',
    api: 'docs',
    summary: 'Read Google Docs text and document structure from a document ID.',
    scopes: ['documents.readonly'],
    tools: ['read_doc'],
    write: {
      scopes: ['documents'],
      tools: ['update_doc'],
      description: 'Edit documents you can access and leave suggestions.',
    },
    documentation: 'https://developers.google.com/workspace/docs/api/guides/configure-mcp-server',
  }),
  googleWorkspaceProvider({
    providerId: 'google-sheets',
    name: 'Google Sheets',
    api: 'sheets',
    summary: 'Read spreadsheet metadata, worksheets, and cell ranges.',
    scopes: ['spreadsheets.readonly'],
    tools: ['get_spreadsheet', 'get_values'],
    write: {
      scopes: ['spreadsheets'],
      tools: [
        'append_values',
        'batch_clear_values',
        'copy_sheet_to_another_spreadsheet',
        'insert_dimension',
        'update_formulas',
        'update_spreadsheet',
        'update_values',
      ],
      description: 'Edit values and formulas, insert rows or columns, and copy sheets.',
    },
    documentation: 'https://developers.google.com/workspace/sheets/api/guides/configure-mcp-server',
  }),
  googleWorkspaceProvider({
    providerId: 'google-slides',
    name: 'Google Slides',
    api: 'slides',
    summary: 'Read Google Slides presentations and edit slides.',
    scopes: ['presentations.readonly'],
    tools: ['read_presentation', 'read_slide_page', 'read_slide_page_thumbnail'],
    write: {
      scopes: ['presentations'],
      tools: ['update_presentation'],
      description: 'Edit presentations you can access.',
    },
    documentation: 'https://developers.google.com/workspace/slides/api/guides/configure-mcp-server',
  }),
  googleWorkspaceProvider({
    providerId: 'google-tasks',
    name: 'Google Tasks',
    api: 'tasks',
    summary: 'Read and organize Google tasks and task lists.',
    scopes: ['tasks.readonly'],
    tools: ['get_task', 'list_task_lists', 'list_tasks'],
    write: {
      scopes: ['tasks'],
      tools: ['complete_task', 'create_task', 'uncomplete_task', 'undelete_task', 'update_task'],
      description: 'Create, edit, complete and restore tasks.',
    },
    documentation: 'https://developers.google.com/workspace/tasks/guides/configure-mcp-server',
  }),
  googleWorkspaceProvider({
    providerId: 'google-chat',
    name: 'Google Chat',
    api: 'chat',
    summary: 'Browse Chat conversations, messages, and memberships.',
    scopes: ['chat.spaces.readonly', 'chat.memberships.readonly', 'chat.messages.readonly'],
    tools: ['list_memberships', 'list_messages', 'search_conversations', 'search_messages'],
    write: {
      scopes: [
        'chat.spaces.readonly',
        'chat.memberships.readonly',
        'chat.messages.readonly',
        'chat.users.readstate',
        'chat.users.spacesettings',
      ],
      tools: [
        'get_notification_settings',
        'mark_as_read',
        'mark_as_unread',
        'update_notification_settings',
      ],
      description:
        'Update your read status and notification settings. Sending messages requires a separate Google approval flow.',
    },
    documentation: 'https://developers.google.com/workspace/chat/api/guides/configure-mcp-server',
  }),
  googleWorkspaceProvider({
    providerId: 'google-contacts',
    name: 'Google Contacts',
    api: 'people',
    endpoint: 'https://people.googleapis.com/mcp/v1',
    protocolVersion: '2025-11-25',
    summary: 'Read your Google profile, saved contacts, and available directory entries.',
    scopes: ['contacts.readonly', 'directory.readonly', 'userinfo.profile'],
    tools: ['get_user_profile', 'search_contacts', 'search_directory_people'],
    documentation: 'https://developers.google.com/people/v1/configure-mcp-server',
  }),
]

export const googleWorkspaceDefinitions = providers.map(({ definition }) => definition)
const profiles = providers.flatMap((provider) => provider.profiles)
const recipes = new Map(
  profiles.map(({ appId, binding, setup, tools, accessSummary }) => {
    return [
      appId,
      { binding: authorizationBinding(binding), target: setup.target, tools, accessSummary },
    ]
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
    connection.endpoint !== recipe.target.url ||
    connection.protocolVersion !== recipe.target.protocolVersion ||
    authorizationBinding(binding) !== recipe.binding
  ) {
    throw new OperationError(
      'UPSTREAM_OAUTH_INVALID',
      'The saved Google Connection setup is unsupported.',
    )
  }

  return { tools: recipe.tools, accessSummary: recipe.accessSummary }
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
