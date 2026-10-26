import type { ProviderDefinition } from "@patchbay/contracts";

const documentation = [
  {
    label: "Official Railway MCP",
    url: "https://docs.railway.com/ai/mcp-server",
  },
];

// Endpoint and OAuth metadata checked against the official public discovery documents, 2026-10-26.
export const railwayDefinition = {
  schemaVersion: 1,
  providerId: "railway",
  revision: 1,
  name: "Railway",
  summary: "Connect to Railway's official hosted MCP with browser sign-in.",
  documentation,
  setups: [
    {
      id: "hosted-mcp",
      profile: "mcp-http-v1",
      requires: ["mcp-2025-03-26", "oauth-code-s256"],
      target: { url: "https://mcp.railway.com", protocolVersion: "2025-03-26" },
      authentication: {
        type: "oauth-code",
        setup: {
          appId: "railway-hosted-mcp",
          issuer: "https://backboard.railway.com",
          metadataEndpoint:
            "https://backboard.railway.com/.well-known/oauth-authorization-server",
          resourceMetadataEndpoint:
            "https://mcp.railway.com/.well-known/oauth-protected-resource",
          resource: "https://mcp.railway.com",
          authorizationEndpoint: "https://backboard.railway.com/oauth/auth",
          tokenEndpoint: "https://backboard.railway.com/oauth/token",
          registrationEndpoint: "https://backboard.railway.com/oauth/register",
          registration: "dynamic",
          clientAuthMethod: "none",
          scopes: ["workspace:member"],
          pkceS256: true,
          issuerResponseParameterSupported: true,
          authorizationParameters: {},
          ignoredCallbackParameters: [],
        },
      },
      guidance: {
        prerequisites: [
          {
            id: "account",
            text: "Sign in to Railway and approve the intended workspace access. Patchbay uses Railway's hosted MCP and automatically registers a separate OAuth client for this Connection.",
            values: [],
            documentation: documentation[0],
          },
        ],
        steps: [
          {
            id: "authorize",
            text: "Continue to Railway, review the workspace permissions, then confirm the selected source when you return to Patchbay.",
            values: [],
            documentation: documentation[0],
          },
        ],
        caveats: [
          "Railway controls available tools, which may include writes and infrastructure changes. Grant only intended tools through Access Groups; Owner classification is required for Read-only mode.",
          "Each Connection has separate registration and tokens. The local source label is not verified account identity. Actual account authorization must be checked separately.",
        ],
        documentation,
      },
    },
  ],
} satisfies ProviderDefinition;
