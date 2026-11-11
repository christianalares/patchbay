import type { ProviderDefinition } from "@patchbay/contracts";

const documentation = [
  {
    label: "Create a Vercel access token",
    url: "https://vercel.com/account/settings/tokens",
  },
  {
    label: "Token and team access",
    url: "https://vercel.com/kb/guide/how-do-i-use-a-vercel-api-access-token",
  },
  {
    label: "List projects",
    url: "https://vercel.com/docs/rest-api/projects/retrieve-a-list-of-projects",
  },
  {
    label: "List deployments",
    url: "https://vercel.com/docs/rest-api/deployments/list-deployments",
  },
  {
    label: "Inspect a deployment",
    url: "https://vercel.com/docs/rest-api/deployments/get-a-deployment-by-id-or-url",
  },
  {
    label: "Read build logs",
    url: "https://vercel.com/docs/rest-api/deployments/get-deployment-events",
  },
  {
    label: "Cancel a deployment",
    url: "https://vercel.com/docs/rest-api/deployments/cancel-a-deployment",
  },
  {
    label: "Redeploy an existing deployment",
    url: "https://vercel.com/docs/rest-api/deployments/create-a-new-deployment",
  },
  {
    label: "Official MCP client requirements",
    url: "https://vercel.com/docs/agent-resources/vercel-mcp",
  },
];

function query(
  name: string,
  schema: Record<string, unknown>,
  description: string,
  required = false,
) {
  return {
    name,
    in: "query",
    style: "form",
    explode: true,
    schema,
    description,
    required,
  };
}
function path(name: string) {
  return {
    name,
    in: "path",
    required: true,
    style: "simple",
    explode: false,
    schema: { type: "string", minLength: 1 },
    description:
      "Deployment ID or hostname where supported. Do not supply a full URL with a scheme or path.",
  };
}
function response(schema: Record<string, unknown>) {
  return {
    "200": {
      description: "Provider JSON within Patchbay response limits.",
      content: { "application/json": { schema } },
    },
  };
}
const team = query(
  "teamId",
  { type: "string", minLength: 1 },
  "Team ID for team-owned resources. Omit for personal resources. The saved token must authorize this team.",
);
const deployment = response({
  type: "object",
  required: ["id"],
  properties: { id: { type: "string" } },
  additionalProperties: true,
});
const limit = query(
  "limit",
  { type: "integer", minimum: 1, maximum: 100 },
  "Maximum items in this page; serialized as a decimal query value.",
);
const until = query(
  "until",
  { type: "integer", minimum: 0 },
  "JavaScript timestamp before which to list items. Use pagination.next explicitly for the next page.",
);

// Release-owned REST subset checked against official endpoint references, 2026-10-30.
export const vercelDefinition = {
  schemaVersion: 1,
  providerId: "vercel",
  revision: 1,
  name: "Vercel",
  summary:
    "Inspect projects, deployments and build logs, cancel builds and redeploy with a Vercel access token.",
  documentation,
  setups: [
    {
      id: "token-rest",
      profile: "openapi-json-v1",
      requires: ["openapi-3.1"],
      target: {
        baseUrl: "https://api.vercel.com",
        securityScheme: "VercelAccessToken",
        securitySelections: {},
        document: {
          openapi: "3.1.1",
          info: {
            title: "Patchbay Vercel API projection",
            version: "1",
            description:
              "Six documented Vercel HTTP operations. Uses an account access token, optionally scoped to a team. Responses preserve additive provider JSON. Pagination requires explicit calls. This is separate from Vercel's hosted OAuth MCP.",
          },
          servers: [{ url: "https://api.vercel.com" }],
          components: {
            securitySchemes: {
              VercelAccessToken: { type: "http", scheme: "bearer" },
            },
          },
          security: [{ VercelAccessToken: [] }],
          paths: {
            "/v10/projects": {
              get: {
                operationId: "listProjects",
                summary:
                  "List projects for the token's user or a selected team",
                description:
                  "Read one page. Token permissions govern project visibility; teamId selects team-owned resources. Only the Owner establishes Read-only classification.",
                parameters: [
                  team,
                  limit,
                  until,
                  query(
                    "from",
                    { type: "string" },
                    "Updated-after timestamp or continuation token accepted by Vercel.",
                  ),
                  query(
                    "search",
                    { type: "string", maxLength: 100 },
                    "Search project names.",
                  ),
                ],
                responses: response({
                  type: ["object", "array", "null"],
                  required: ["projects"],
                  properties: {
                    projects: {
                      type: "array",
                      items: { type: "object", additionalProperties: true },
                    },
                    pagination: { type: "object", additionalProperties: true },
                  },
                  items: { type: "object", additionalProperties: true },
                  additionalProperties: true,
                }),
              },
            },
            "/v7/deployments": {
              get: {
                operationId: "listDeployments",
                summary: "List deployments in a project or team",
                description:
                  "Read one page. Status is provider state, not proof of a successful deployment. Pagination is explicit. Only the Owner establishes Read-only classification.",
                parameters: [
                  team,
                  limit,
                  until,
                  query(
                    "projectId",
                    { type: "string" },
                    "Filter by project ID or name.",
                  ),
                  query(
                    "target",
                    { type: "string" },
                    "Filter by deployment environment.",
                  ),
                  query(
                    "state",
                    { type: "string" },
                    "Comma-separated states, for example BUILDING,READY.",
                  ),
                  query(
                    "since",
                    { type: "integer", minimum: 0 },
                    "JavaScript timestamp after which to list deployments.",
                  ),
                  query(
                    "branch",
                    { type: "string" },
                    "Filter by Git branch name.",
                  ),
                ],
                responses: response({
                  type: "object",
                  required: ["deployments"],
                  properties: {
                    deployments: {
                      type: "array",
                      items: { type: "object", additionalProperties: true },
                    },
                    pagination: { type: "object", additionalProperties: true },
                  },
                  additionalProperties: true,
                }),
              },
            },
            "/v13/deployments/{idOrUrl}": {
              get: {
                operationId: "getDeployment",
                summary: "Inspect deployment status and details",
                description:
                  "Supply the deployment ID or bare hostname. Details may contain private configuration and repository metadata. Only the Owner establishes Read-only classification.",
                parameters: [path("idOrUrl"), team],
                responses: deployment,
              },
            },
            "/v3/deployments/{idOrUrl}/events": {
              get: {
                operationId: "getBuildLogs",
                summary: "Read a bounded snapshot of deployment build logs",
                description:
                  "Build logs only, as JSON; live streams and runtime logs are outside this projection. Supply follow=0, delimiter=0, builds=1 and a positive limit. Logs can contain private data. Only the Owner establishes Read-only classification.",
                parameters: [
                  path("idOrUrl"),
                  team,
                  query(
                    "follow",
                    { type: "integer", const: 0 },
                    "Disable live streaming.",
                    true,
                  ),
                  query(
                    "delimiter",
                    { type: "integer", const: 0 },
                    "Disable streaming delimiters.",
                    true,
                  ),
                  query(
                    "builds",
                    { type: "integer", const: 1 },
                    "Select build logs.",
                    true,
                  ),
                  query(
                    "limit",
                    { type: "integer", minimum: 1, maximum: 1000 },
                    "Maximum log events; unbounded -1 is not supported.",
                    true,
                  ),
                  query(
                    "direction",
                    { type: "string", enum: ["forward", "backward"] },
                    "Event order.",
                  ),
                  query(
                    "since",
                    { type: "integer", minimum: 0 },
                    "Start timestamp.",
                  ),
                  query(
                    "until",
                    { type: "integer", minimum: 0 },
                    "End timestamp.",
                  ),
                ],
                responses: response({
                  type: ["array", "null"],
                  items: {
                    type: ["object", "null"],
                    additionalProperties: true,
                  },
                }),
              },
            },
            "/v12/deployments/{id}/cancel": {
              patch: {
                operationId: "cancelDeployment",
                summary: "Cancel a deployment that is still building",
                description:
                  "Stops an in-progress build. Vercel rejects deployments that are no longer cancelable. This write does not roll back an existing production deployment and is not retried automatically.",
                parameters: [path("id"), team],
                responses: deployment,
              },
            },
            "/v13/deployments": {
              post: {
                operationId: "redeployDeployment",
                summary: "Redeploy an existing deployment",
                description:
                  "Creates a new deployment from deploymentId, inheriting original settings and environment variables. Requires the project name. Omitted target uses the API's preview default; production assigns production aliases and can publish a site. Can cause builds and charges. Inspect the returned ID's readyState before claiming success. No automatic retry or polling.",
                parameters: [team],
                requestBody: {
                  required: true,
                  content: {
                    "application/json": {
                      schema: {
                        type: "object",
                        required: ["name", "deploymentId"],
                        properties: {
                          name: { type: "string", minLength: 1 },
                          deploymentId: { type: "string", minLength: 1 },
                          target: {
                            type: "string",
                            enum: ["staging", "production"],
                          },
                        },
                        additionalProperties: false,
                      },
                    },
                  },
                },
                responses: deployment,
              },
            },
          },
        },
      },
      authentication: { type: "bearer" },
      guidance: {
        prerequisites: [
          {
            id: "access-token",
            text: "In Vercel, select your Personal Account, open Settings → Tokens, and create a token named Patchbay. Scope it to the intended team where possible and choose a suitable expiration. Copy the token when shown; the full value is only displayed once. Token settings: https://vercel.com/account/settings/tokens",
            values: [],
            documentation: documentation[0],
          },
        ],
        steps: [
          {
            id: "save-token",
            text: "Paste only the token into Integration token, without a Bearer prefix. Name the Connection for the intended account or team. For team-owned resources, supply its teamId in tool arguments; for personal resources omit it. Use separate tokens and Connections for separate intended sources, then grant only intended tools through Access Groups.",
            values: [],
            documentation: documentation[1],
          },
        ],
        caveats: [
          "This is Patchbay's REST API integration. Vercel's official hosted MCP uses browser OAuth but only accepts clients reviewed and approved by Vercel. This recipe does not require that MCP client approval.",
          "A token's Vercel permissions govern actual access. Connection names and teamId arguments do not restrict a broad token; scope the token at Vercel. Access Groups select complete tools, not individual team or project arguments. Only the Owner establishes Read-only classification.",
          "Cancellation changes a build. Redeploy creates a new deployment and may incur costs; target=production can publish to production aliases. A returned deployment is not necessarily ready. Check its readyState explicitly before claiming success.",
          "Project details and build logs can contain private data. Pagination and log limits require explicit calls. File uploads, new-project deployment, environment-variable management, runtime log streaming and automatic polling are outside this projection.",
          "Replace expired or revoked tokens in Connection settings. Removing the Connection does not revoke its Vercel token. Setup does not deploy, cancel or verify real account access.",
        ],
        documentation,
      },
    },
  ],
} satisfies ProviderDefinition;
