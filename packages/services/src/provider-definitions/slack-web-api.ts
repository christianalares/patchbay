import type { ProviderDefinition } from "@patchbay/contracts";

const scopes = [
  "channels:read",
  "groups:read",
  "im:read",
  "mpim:read",
  "channels:history",
  "groups:history",
  "im:history",
  "mpim:history",
  "search:read",
  "users:read",
];
const authorizationUrl = "https://slack.com/oauth/v2_user/authorize";
const tokenUrl = "https://slack.com/api/oauth.v2.user.access";
const baseUrl = "https://slack.com/api";
const documentation = [
  {
    label: "Slack user OAuth",
    url: "https://docs.slack.dev/authentication/installing-with-oauth/",
  },
  {
    label: "Slack app distribution",
    url: "https://docs.slack.dev/app-management/distribution/",
  },
  {
    label: "Slack PKCE setup and refresh lifetime",
    url: "https://docs.slack.dev/authentication/using-pkce/",
  },
  {
    label: "Slack user-token access",
    url: "https://docs.slack.dev/authentication/tokens/#user-tokens",
  },
  {
    label: "Slack app approval",
    url: "https://slack.com/help/articles/202035138-Add-apps-to-your-Slack-workspace",
  },
];
const identifier = {
  type: "string",
  pattern: "^[A-Z][A-Z0-9]+$",
  maxLength: 100,
};
const timestamp = {
  type: "string",
  pattern: "^[0-9]{10,}\\.[0-9]{6}$",
  maxLength: 30,
};
const cursor = { type: "string", maxLength: 2000 };
const limit = { type: "integer", minimum: 1, maximum: 100 };
const pagination = { cursor, limit };
function operation(
  operationId: string,
  summary: string,
  parameters: Record<string, Record<string, unknown>>,
  required: string[] = [],
) {
  return {
    get: {
      operationId,
      summary,
      description:
        "Acts as the authorizing Slack user. Read one page explicitly; does not join channels or mark messages read. Slack returns ok:false for API errors, including missing permissions or expired access. Only Owner review establishes Read-only classification.",
      parameters: Object.entries(parameters).map(([name, schema]) => {
        return {
          name,
          in: "query",
          required: required.includes(name),
          style: "form",
          explode: false,
          schema,
        };
      }),
      responses: {
        "200": {
          description:
            "Slack JSON response; inspect ok and error before using results",
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["ok"],
                properties: {
                  ok: { type: "boolean" },
                  error: { type: "string" },
                },
                additionalProperties: true,
              },
            },
          },
        },
      },
    },
  };
}

// Release-owned read projection, checked against Slack's method and OAuth docs on 2026-11-11.
export const slackWebApiSetup = {
  id: "web-api",
  profile: "openapi-json-v1",
  requires: ["openapi-3.1", "oauth-code-s256", "oauth-slack-user-rfc-v1"],
  target: {
    baseUrl,
    securityScheme: "SlackUserOAuth",
    securitySelections: {},
    document: {
      openapi: "3.1.1",
      info: {
        title: "Patchbay Slack user read projection",
        version: "1",
        description:
          "Six fixed Slack Web API reads. No bot, writes, implicit pagination or downloaded executable tools. Slack API error envelopes remain explicit JSON results.",
      },
      servers: [{ url: baseUrl }],
      components: {
        securitySchemes: {
          SlackUserOAuth: {
            type: "oauth2",
            flows: {
              authorizationCode: {
                authorizationUrl,
                tokenUrl,
                scopes: Object.fromEntries(
                  scopes.map((scope) => [
                    scope,
                    "Read Slack as the authorizing member",
                  ]),
                ),
              },
            },
          },
        },
      },
      security: [{ SlackUserOAuth: scopes }],
      paths: {
        "/auth.test": operation(
          "slack_user_identity",
          "Identify the connected Slack workspace and user",
          {},
        ),
        "/conversations.list": operation(
          "slack_list_channels",
          "List channels and conversations visible to the connected user",
          {
            ...pagination,
            types: {
              type: "string",
              enum: [
                "public_channel",
                "private_channel",
                "im",
                "mpim",
                "public_channel,private_channel",
                "public_channel,private_channel,im,mpim",
              ],
            },
            exclude_archived: { type: "boolean" },
          },
        ),
        "/conversations.history": operation(
          "slack_channel_history",
          "Read a channel or direct-message conversation",
          {
            channel: identifier,
            ...pagination,
            oldest: timestamp,
            latest: timestamp,
          },
          ["channel"],
        ),
        "/conversations.replies": operation(
          "slack_thread_replies",
          "Read replies in a channel or direct-message thread",
          {
            channel: identifier,
            ts: timestamp,
            ...pagination,
          },
          ["channel", "ts"],
        ),
        "/search.messages": operation(
          "slack_search_messages",
          "Search messages visible to the connected Slack user",
          {
            query: { type: "string", minLength: 1, maxLength: 4000 },
            count: limit,
            page: { type: "integer", minimum: 1, maximum: 100 },
          },
          ["query"],
        ),
        "/users.info": operation(
          "slack_user_info",
          "Read a user's profile in the connected workspace",
          { user: identifier },
          ["user"],
        ),
      },
    },
  },
  authentication: {
    type: "oauth-code",
    setup: {
      appId: "slack-web-api",
      issuer: "https://slack.com",
      pkceS256: true,
      issuerResponseParameterSupported: false,
      authorizationEndpoint: authorizationUrl,
      tokenEndpoint: tokenUrl,
      registration: "preregistered",
      clientAuthMethod: "none",
      tokenResponseProfile: "slack-user-rfc",
      scopes,
      authorizationParameters: {},
      ignoredCallbackParameters: [],
    },
  },
  guidance: {
    prerequisites: [
      {
        id: "app",
        text: "Register a Patchbay Slack app with User Token Scopes only. No bot, client CLI or server browser is needed. You can register it in a workspace you control and enable distribution to authorize it in other workspaces. Members can connect where workspace policy permits app authorization; restricted workspaces require administrator approval.",
        values: [],
        documentation: documentation[1],
      },
      {
        id: "access",
        text: "This Connection acts as the authorizing Slack user and can read channels, private channels and DMs allowed by that user's Slack access and granted scopes. There is no channel allowlist. Access Groups select tools. This setup requests read access only.",
        values: [],
        documentation: documentation[3],
      },
    ],
    steps: [
      {
        id: "callback",
        text: "Register this exact HTTPS Redirect URL under OAuth & Permissions in your Slack app. Complete sign-in in the browser opening this dashboard; Slack returns here and Patchbay stores the user grant on its server.",
        values: ["callback"],
        documentation: documentation[0],
      },
      {
        id: "scopes",
        text: "Add the following User Token Scopes. Do not configure Bot Token Scopes or a bot user. Enable app distribution under Manage Distribution to connect unrelated workspaces; each workspace/user needs its own consent and Connection.",
        values: ["scopes"],
        documentation: documentation[1],
      },
      {
        id: "pkce",
        text: "Enable PKCE under OAuth & Permissions before connecting. This is Slack's one-way public-client setting. Patchbay uses S256 and needs the Client ID only, with no client secret. PKCE-enabled apps have refresh tokens that expire after 30 days; enable token rotation for web grants if desired and reconnect when Slack requires it.",
        values: [],
        documentation: documentation[2],
      },
      {
        id: "consent",
        text: "Save the Slack app's Client ID, authorize the intended workspace and user in your browser, then explicitly confirm the returned grant. The authorization is an app grant even without a bot and cannot bypass workspace approval rules.",
        values: [],
        documentation: documentation[4],
      },
    ],
    caveats: [
      "This uses the regular Slack Web API behind Patchbay's MCP, not Slack's hosted MCP service. Unlisted app distribution is available for testing/pilots; public commercial distribution and workspace policy can require Marketplace review.",
      "Slack determines API availability, permissions and rate limits. Requests and pagination are explicit, with no automatic retry. Slack JSON errors include ok:false; check the returned error and reconnect if access is revoked or expired.",
      "Separate Connections keep separate user grants, but Slack can couple grants for the same app and user. Disconnect removes local access without uninstalling or revoking the Slack app. Labels are not verified account identity; call the identity tool explicitly to verify the selected workspace/user.",
    ],
    documentation,
  },
} satisfies ProviderDefinition["setups"][number];
