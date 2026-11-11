import type { ProviderDefinition } from "@patchbay/contracts";
import { slackWebApiSetup } from "./slack-web-api.js";

const documentation = [
  {
    label: "Slack MCP setup and user scopes",
    url: "https://docs.slack.dev/ai/slack-mcp-server/",
  },
  {
    label: "Slack user-token exchange",
    url: "https://docs.slack.dev/reference/methods/oauth.v2.user.access/",
  },
  { label: "Slack app settings", url: "https://api.slack.com/apps" },
  {
    label: "Slack token rotation",
    url: "https://docs.slack.dev/authentication/using-token-rotation/",
  },
];

// Official MCP discovery documents and scope menu checked on 2026-11-06.
export const slackDefinition = {
  schemaVersion: 1,
  providerId: "slack",
  revision: 3,
  name: "Slack",
  summary:
    "Read Slack channels, DMs and threads as the authorizing Slack user. Browser-based user OAuth; no bot or local CLI is needed. Existing browser-session and hosted MCP setups remain available.",
  documentation,
  setups: [
    slackWebApiSetup,
    {
      id: "hosted-mcp",
      profile: "mcp-http-v1",
      requires: [
        "mcp-2025-03-26",
        "oauth-code-s256",
        "oauth-resource-uri-v1",
        "oauth-slack-user-v1",
      ],
      target: {
        url: "https://mcp.slack.com/mcp",
        protocolVersion: "2025-03-26",
      },
      authentication: {
        type: "oauth-code",
        setup: {
          appId: "slack-hosted-mcp",
          issuer: "https://mcp.slack.com",
          metadataEndpoint:
            "https://mcp.slack.com/.well-known/oauth-authorization-server",
          resourceMetadataEndpoint:
            "https://mcp.slack.com/.well-known/oauth-protected-resource",
          resource: "https://mcp.slack.com",
          authorizationEndpoint: "https://slack.com/oauth/v2_user/authorize",
          tokenEndpoint: "https://slack.com/api/oauth.v2.user.access",
          registration: "preregistered",
          clientAuthMethod: "client_secret_post",
          pkceS256: true,
          issuerResponseParameterSupported: false,
          tokenResponseProfile: "slack-user",
          scopes: [
            "search:read.public",
            "search:read.private",
            "search:read.mpim",
            "search:read.im",
            "search:read.files",
            "search:read.users",
            "chat:write",
            "channels:history",
            "groups:history",
            "mpim:history",
            "im:history",
            "canvases:read",
            "canvases:write",
            "users:read",
            "users:read.email",
            "reactions:write",
            "reactions:read",
            "emoji:read",
            "files:read",
            "files:write",
            "channels:write",
            "groups:write",
            "im:write",
            "mpim:write",
            "channels:read",
            "groups:read",
            "mpim:read",
            "im:read",
            "lists:read",
            "lists:write",
          ],
          authorizationParameters: {},
          ignoredCallbackParameters: [],
        },
      },
      guidance: {
        prerequisites: [
          {
            id: "app",
            text: "Create an internal Slack app for the intended workspace, or use your own Marketplace-published app. Slack does not support dynamic registration or MCP access for unlisted distributed apps. You need permission to install or approve the app and its user scopes.",
            values: [],
            documentation: documentation[0],
          },
          {
            id: "user-access",
            text: "This Connection acts as the authorizing Slack user. Public-channel search can include channels they have not joined; private channels and DMs follow their Slack access and consent. Patchbay has no channel allowlist. Access Groups restrict tools, not channel arguments.",
            values: [],
            documentation: documentation[0],
          },
        ],
        steps: [
          {
            id: "callback",
            text: "Add this exact callback to OAuth & Permissions → Redirect URLs in your Slack app. Use a stable HTTPS dashboard address for remote installations. Patchbay always uses S256 and the client_secret_post method advertised by Slack's MCP metadata.",
            values: ["callback"],
            documentation: documentation[2],
          },
          {
            id: "scopes",
            text: "Add these permissions under User Token Scopes, not Bot Token Scopes. The recipe includes search, history, messages, reactions, canvases, files and lists. Review the full requested access before approving the Connection. Runtime tool discovery does not add scopes.",
            values: ["scopes"],
            documentation: documentation[0],
          },
          {
            id: "credentials",
            text: "Copy the app's Client ID and Client Secret from Basic Information into Patchbay's protected app form or CLI stdin. Never paste tokens or secrets into an agent prompt. Continue to Slack, choose the intended workspace/user, then review and explicitly confirm the returned grant in Patchbay.",
            values: [],
            documentation: documentation[2],
          },
          {
            id: "rotation",
            text: "If unattended access needs rotating credentials, configure token rotation in Slack before authorizing. Patchbay reports the expiry, scopes and refresh availability Slack actually returns; an access token without refresh requires reconnection when it expires.",
            values: [],
            documentation: documentation[3],
          },
        ],
        caveats: [
          "Messages, reactions and other writes act as the authorizing user. Sharing this Connection delegates that user's Slack authority for the permitted tools. Tool filters and channel arguments are not channel access restrictions.",
          "Separate Connections keep separate local credentials. Slack may couple grants for the same app and user; labels do not verify identity and local disconnect does not revoke Slack's grant.",
          "Slack controls the available tools and workspace eligibility. Owner classification establishes Read-only access; upstream tool hints alone do not. Real workspace approval and consent must be verified separately.",
        ],
        documentation,
      },
    },
  ],
} satisfies ProviderDefinition;
