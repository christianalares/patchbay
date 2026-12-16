import type { ProviderDefinition } from '@patchbay/contracts'

type Authentication = ProviderDefinition['setups'][number]['authentication']
function nativeProvider(input: {
  id: string
  name: string
  endpoint: string
  documentation: string
  summary: string
  prerequisite: string
  authentication: Authentication
  caveats?: string[]
  manualTokenPrerequisite?: string
  revision?: number
}): ProviderDefinition {
  const documentation = [{ label: `Official ${input.name} MCP setup`, url: input.documentation }]
  const setup: ProviderDefinition['setups'][number] = {
    id: 'hosted-mcp',
    profile: 'mcp-http-v1',
    requires: [
      'mcp-2025-03-26',
      ...(input.authentication.type === 'oauth-code' ? ['oauth-code-s256' as const] : []),
    ],
    target: { url: input.endpoint, protocolVersion: '2025-03-26' },
    authentication: input.authentication,
    guidance: {
      prerequisites: [
        { id: 'account', text: input.prerequisite, values: [], documentation: documentation[0] },
      ],
      steps: [
        {
          id: 'connect',
          text: "Add a named Connection for the intended source, complete authentication, then refresh tools to discover the provider's current MCP tools. Grant only intended tools through Access Groups.",
          values: [],
          documentation: documentation[0],
        },
      ],
      caveats: [
        "Tools come from the provider's hosted MCP and can change or include writes. Provider-side token permissions and Patchbay Access Groups both apply. Only the Owner establishes Read-only classification.",
        'Each Connection keeps separate credentials and grants. Saved labels do not verify the provider account. Actual account access must be checked separately.',
        ...(input.caveats ?? []),
      ],
      documentation,
    },
  }
  const setups = [setup]
  if (input.manualTokenPrerequisite) {
    setups.push({
      ...setup,
      id: 'hosted-mcp-token',
      requires: ['mcp-2025-03-26'],
      authentication: { type: 'bearer' },
      guidance: {
        ...setup.guidance,
        prerequisites: [
          {
            id: 'account',
            text: input.manualTokenPrerequisite,
            values: [],
            documentation: documentation[0],
          },
        ],
      },
    })
  }

  return {
    schemaVersion: 1,
    providerId: input.id,
    revision: input.revision ?? 1,
    name: input.name,
    summary: input.summary,
    documentation,
    setups,
  }
}

function publicMcpOAuth(input: {
  appId: string
  issuer: string
  metadataEndpoint: string
  resource: string
  resourceMetadataEndpoint: string
  authorizationEndpoint: string
  tokenEndpoint: string
  registrationEndpoint: string
  scopes: string[]
}): Authentication {
  return {
    type: 'oauth-code',
    setup: {
      ...input,
      registration: 'dynamic',
      clientAuthMethod: 'none',
      pkceS256: true,
      issuerResponseParameterSupported: false,
      authorizationParameters: {},
      ignoredCallbackParameters: [],
    },
  }
}

export const nativeMcpDefinitions = [
  nativeProvider({
    id: 'airtable',
    name: 'Airtable',
    endpoint: 'https://mcp.airtable.com/mcp',
    documentation: 'https://support.airtable.com/articles/9897799762-using-the-airtable-mcp-server',
    summary: 'Browse Airtable bases, table schemas, and records.',
    prerequisite: 'Sign in to Airtable and choose the bases to share for record and schema reads.',
    manualTokenPrerequisite:
      'Create an Airtable personal access token with record and schema read access to the intended bases. Paste the token here.',
    authentication: publicMcpOAuth({
      appId: 'airtable-hosted-mcp',
      issuer: 'https://airtable.com/oauth2/v1',
      metadataEndpoint: 'https://airtable.com/.well-known/oauth-authorization-server/oauth2/v1',
      resource: 'https://mcp.airtable.com',
      resourceMetadataEndpoint: 'https://mcp.airtable.com/.well-known/oauth-protected-resource/mcp',
      authorizationEndpoint: 'https://airtable.com/oauth2/v1/authorize',
      tokenEndpoint: 'https://airtable.com/oauth2/v1/token',
      registrationEndpoint: 'https://airtable.com/oauth2/v1/register',
      scopes: ['data.records:read', 'schema.bases:read'],
    }),
  }),
  nativeProvider({
    id: 'posthog',
    name: 'PostHog',
    endpoint: 'https://mcp.posthog.com/mcp',
    documentation: 'https://posthog.com/docs/model-context-protocol',
    summary: 'Connect PostHog to query product analytics and inspect project data.',
    prerequisite: 'Sign in to PostHog and approve project and query reads.',
    manualTokenPrerequisite:
      'Create a PostHog personal API key using the MCP Server preset. Limit the key to the projects and permissions you want to share.',
    authentication: publicMcpOAuth({
      appId: 'posthog-hosted-mcp',
      issuer: 'https://oauth.posthog.com',
      metadataEndpoint: 'https://oauth.posthog.com/.well-known/oauth-authorization-server',
      resource: 'https://mcp.posthog.com/mcp',
      resourceMetadataEndpoint: 'https://mcp.posthog.com/.well-known/oauth-protected-resource/mcp',
      authorizationEndpoint: 'https://oauth.posthog.com/oauth/authorize/',
      tokenEndpoint: 'https://oauth.posthog.com/oauth/token/',
      registrationEndpoint: 'https://oauth.posthog.com/oauth/register/',
      scopes: ['project:read', 'query:read'],
    }),
  }),
  nativeProvider({
    id: 'stripe',
    name: 'Stripe',
    endpoint: 'https://mcp.stripe.com/',
    documentation: 'https://docs.stripe.com/mcp',
    summary: 'Connect to Stripe for payments, invoices, customers, and account data.',
    prerequisite: 'Sign in to Stripe and choose the account or sandbox to authorize.',
    manualTokenPrerequisite:
      'Create a Stripe agent API key restricted to the resources and permissions you intend to share, then paste it here.',
    authentication: publicMcpOAuth({
      appId: 'stripe-hosted-mcp',
      issuer: 'https://access.stripe.com/mcp',
      metadataEndpoint: 'https://access.stripe.com/.well-known/oauth-authorization-server/mcp',
      resource: 'https://mcp.stripe.com',
      resourceMetadataEndpoint: 'https://mcp.stripe.com/.well-known/oauth-protected-resource',
      authorizationEndpoint: 'https://access.stripe.com/mcp/oauth2/authorize',
      tokenEndpoint: 'https://access.stripe.com/mcp/oauth2/token',
      registrationEndpoint: 'https://access.stripe.com/mcp/oauth2/register',
      scopes: ['mcp'],
    }),
  }),
  nativeProvider({
    id: 'github',
    name: 'GitHub',
    endpoint: 'https://api.githubcopilot.com/mcp/',
    summary: "Use GitHub's official MCP tools with a scoped personal access token.",
    documentation:
      'https://docs.github.com/en/copilot/how-tos/copilot-in-your-ide/customize-copilot/extend-copilot-with-tools-and-context/set-up-the-github-mcp-server',
    prerequisite:
      'Create a GitHub fine-grained personal access token for only the intended repositories and permissions. Organization approval or SSO authorization may be required. Paste the token; no OAuth application or local MCP process is needed for this route.',
    authentication: { type: 'bearer' },
  }),
  nativeProvider({
    id: 'supabase',
    name: 'Supabase',
    endpoint: 'https://mcp.supabase.com/mcp',
    summary: "Use Supabase's hosted MCP with a project-scoped management token.",
    documentation: 'https://supabase.com/docs/guides/ai-tools/mcp',
    prerequisite:
      "Create a Supabase management personal access token scoped to the intended projects and permissions. This is not an anon, publishable or service-role database key. Patchbay uses the documented manual-token route to Supabase's hosted MCP.",
    authentication: { type: 'bearer' },
    caveats: [
      "Supabase's hosted MCP is currently marked Beta. The token can authorize database queries or infrastructure changes according to its provider permissions; scope it at Supabase before sharing tools.",
    ],
  }),
  nativeProvider({
    id: 'neon',
    revision: 2,
    name: 'Neon',
    endpoint: 'https://mcp.neon.tech/mcp',
    summary: "Connect to Neon's official MCP with browser sign-in and read access.",
    documentation: 'https://neon.com/docs/ai/connect-mcp-clients-to-neon',
    prerequisite:
      "Sign in to Neon and review access for the intended account. Patchbay automatically registers this Connection with Neon's hosted MCP. This recipe requests read access.",
    authentication: {
      type: 'oauth-code',
      setup: {
        appId: 'neon-hosted-mcp',
        issuer: 'https://mcp.neon.tech',
        metadataEndpoint: 'https://mcp.neon.tech/.well-known/oauth-authorization-server',
        resourceMetadataEndpoint: 'https://mcp.neon.tech/.well-known/oauth-protected-resource/mcp',
        resource: 'https://mcp.neon.tech/mcp',
        authorizationEndpoint: 'https://mcp.neon.tech/api/authorize',
        tokenEndpoint: 'https://mcp.neon.tech/api/token',
        registrationEndpoint: 'https://mcp.neon.tech/api/register',
        registration: 'dynamic',
        clientAuthMethod: 'none',
        scopes: ['read'],
        pkceS256: true,
        issuerResponseParameterSupported: true,
        authorizationParameters: {},
        ignoredCallbackParameters: [],
      },
    },
  }),
  nativeProvider({
    id: 'cloudflare',
    revision: 2,
    name: 'Cloudflare',
    endpoint: 'https://mcp.cloudflare.com/mcp',
    summary: "Connect to Cloudflare's official MCP and choose permissions in Cloudflare.",
    documentation:
      'https://developers.cloudflare.com/agents/model-context-protocol/cloudflare/servers-for-cloudflare/',
    prerequisite:
      'Sign in to Cloudflare, select the intended accounts and review the API permissions in its consent flow. Patchbay automatically registers a separate OAuth client for this Connection.',
    manualTokenPrerequisite:
      'Create a Cloudflare user or account API token and choose the accounts and permissions it should use. Paste the API token here to connect to the official Cloudflare MCP server.',
    authentication: {
      type: 'oauth-code',
      setup: {
        appId: 'cloudflare-hosted-mcp',
        issuer: 'https://mcp.cloudflare.com',
        metadataEndpoint: 'https://mcp.cloudflare.com/.well-known/oauth-authorization-server',
        resourceMetadataEndpoint:
          'https://mcp.cloudflare.com/.well-known/oauth-protected-resource/mcp',
        resource: 'https://mcp.cloudflare.com/mcp',
        authorizationEndpoint: 'https://mcp.cloudflare.com/authorize',
        tokenEndpoint: 'https://mcp.cloudflare.com/token',
        registrationEndpoint: 'https://mcp.cloudflare.com/register',
        registration: 'dynamic',
        clientAuthMethod: 'none',
        scopes: ['user:read', 'account:read', 'offline_access'],
        pkceS256: true,
        issuerResponseParameterSupported: true,
        authorizationParameters: {},
        ignoredCallbackParameters: [],
      },
    },
    caveats: [
      'Cloudflare enforces the selected account and API permissions for operations called through its execute tool.',
    ],
  }),
]
