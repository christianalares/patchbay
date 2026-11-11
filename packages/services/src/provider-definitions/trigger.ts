import type { ProviderDefinition } from "@patchbay/contracts";

const documentation = [
  {
    label: "Environment API keys",
    url: "https://trigger.dev/docs/management/authentication",
  },
  { label: "List runs", url: "https://trigger.dev/docs/management/runs/list" },
  {
    label: "Retrieve a run",
    url: "https://trigger.dev/docs/management/runs/retrieve",
  },
  {
    label: "Retrieve a run trace",
    url: "https://trigger.dev/docs/management/runs/retrieve-trace",
  },
  {
    label: "Trigger a task",
    url: "https://trigger.dev/docs/management/tasks/trigger",
  },
  {
    label: "Cancel a run",
    url: "https://trigger.dev/docs/management/runs/cancel",
  },
  {
    label: "Replay a run",
    url: "https://trigger.dev/docs/management/runs/replay",
  },
  {
    label: "Official local MCP server",
    url: "https://trigger.dev/docs/mcp-introduction",
  },
];

function queryParameter(
  name: string,
  schema: Record<string, unknown>,
  description: string,
) {
  return {
    name,
    in: "query",
    style: "form",
    explode: true,
    schema,
    description,
  };
}

const runIdParameter = {
  name: "runId",
  in: "path",
  required: true,
  style: "simple",
  explode: false,
  schema: { type: "string", minLength: 1 },
};
function jsonResponse(schema: Record<string, unknown>) {
  return {
    "200": {
      description: "Provider JSON within Patchbay response limits.",
      content: { "application/json": { schema } },
    },
  };
}
const idResponse = jsonResponse({
  type: "object",
  required: ["id"],
  properties: { id: { type: "string" } },
  additionalProperties: true,
});

// Release-owned, bounded REST projection checked against official references, 2026-10-30.
// Bracketed scalar query names preserve the documented wire format without deepObject support.
export const triggerDefinition = {
  schemaVersion: 1,
  providerId: "trigger",
  revision: 1,
  name: "Trigger.dev",
  summary:
    "Inspect runs and traces, trigger tasks, cancel runs and replay them with an environment API key.",
  documentation,
  setups: [
    {
      id: "environment-rest",
      profile: "openapi-json-v1",
      requires: ["openapi-3.1"],
      target: {
        baseUrl: "https://api.trigger.dev",
        securityScheme: "TriggerEnvironmentKey",
        securitySelections: {},
        document: {
          openapi: "3.1.1",
          info: {
            title: "Patchbay Trigger.dev environment API projection",
            version: "1",
            description:
              "Patchbay's bounded projection of six documented Trigger.dev HTTP operations, reviewed 2026-10-30. Uses one environment API key. Partial response validation preserves provider JSON. Pagination requires explicit calls. The official CLI MCP, project initialization and deployment are separate capabilities.",
          },
          servers: [{ url: "https://api.trigger.dev" }],
          components: {
            securitySchemes: {
              TriggerEnvironmentKey: { type: "http", scheme: "bearer" },
            },
          },
          security: [{ TriggerEnvironmentKey: [] }],
          paths: {
            "/api/v1/runs": {
              get: {
                operationId: "listRuns",
                summary: "List runs in this project environment",
                description:
                  "Read one page of runs. Without a date filter, Trigger.dev returns the last seven days. Use pagination.next as page[after] explicitly. Comma-separate status, taskIdentifier and tag filters. Only the Owner establishes Read-only classification.",
                parameters: [
                  queryParameter(
                    "page[size]",
                    { type: "integer", minimum: 10, maximum: 100 },
                    "Number of runs per page.",
                  ),
                  queryParameter(
                    "page[after]",
                    { type: "string" },
                    "Next-page run cursor.",
                  ),
                  queryParameter(
                    "page[before]",
                    { type: "string" },
                    "Previous-page run cursor.",
                  ),
                  queryParameter(
                    "filter[status]",
                    { type: "string" },
                    "Comma-separated run statuses, for example FAILED,COMPLETED.",
                  ),
                  queryParameter(
                    "filter[taskIdentifier]",
                    { type: "string" },
                    "Comma-separated task identifiers.",
                  ),
                  queryParameter(
                    "filter[tag]",
                    { type: "string" },
                    "Comma-separated run tags.",
                  ),
                  queryParameter(
                    "filter[createdAt][period]",
                    { type: "string" },
                    "Relative period, for example 1d.",
                  ),
                  queryParameter(
                    "filter[createdAt][from]",
                    { type: "string" },
                    "Inclusive ISO date-time start.",
                  ),
                  queryParameter(
                    "filter[createdAt][to]",
                    { type: "string" },
                    "ISO date-time end.",
                  ),
                ],
                responses: jsonResponse({
                  type: "object",
                  required: ["data"],
                  properties: {
                    data: {
                      type: "array",
                      items: { type: "object", additionalProperties: true },
                    },
                    pagination: { type: "object", additionalProperties: true },
                  },
                  additionalProperties: true,
                }),
              },
            },
            "/api/v3/runs/{runId}": {
              get: {
                operationId: "retrieveRun",
                summary: "Read run status, payload, output and attempts",
                description:
                  "Run details can contain private task payloads and results. Only the Owner establishes Read-only classification.",
                parameters: [runIdParameter],
                responses: idResponse,
              },
            },
            "/api/v1/runs/{runId}/trace": {
              get: {
                operationId: "retrieveRunTrace",
                summary: "Read a run's trace and logs",
                description:
                  "Read the run's trace subtree, or explicitly request pages of flat spans for a root run. Logs and spans can contain private data. Only the Owner establishes Read-only classification.",
                parameters: [
                  runIdParameter,
                  queryParameter(
                    "page[size]",
                    { type: "integer", minimum: 1000, maximum: 10000 },
                    "Request a page of flat spans for a trace-root run.",
                  ),
                  queryParameter(
                    "page[after]",
                    { type: "string" },
                    "Opaque cursor from pagination.next.",
                  ),
                ],
                responses: jsonResponse({
                  type: "object",
                  additionalProperties: true,
                }),
              },
            },
            "/api/v1/tasks/{taskIdentifier}/trigger": {
              post: {
                operationId: "triggerTask",
                summary: "Trigger a task in this environment",
                description:
                  "Creates a run and can cause external side effects. Supply options.idempotencyKey when a caller may retry. Patchbay does not retry the request automatically.",
                parameters: [
                  {
                    name: "taskIdentifier",
                    in: "path",
                    required: true,
                    style: "simple",
                    explode: false,
                    schema: { type: "string", minLength: 1 },
                  },
                ],
                requestBody: {
                  required: true,
                  content: {
                    "application/json": {
                      schema: {
                        type: "object",
                        required: ["payload"],
                        properties: {
                          payload: {},
                          context: {},
                          options: {
                            type: "object",
                            properties: {
                              idempotencyKey: { type: "string", minLength: 1 },
                              delay: { type: "string" },
                              tags: {
                                type: "array",
                                maxItems: 10,
                                items: { type: "string", maxLength: 128 },
                              },
                            },
                            additionalProperties: false,
                          },
                        },
                        additionalProperties: false,
                      },
                    },
                  },
                },
                responses: idResponse,
              },
            },
            "/api/v2/runs/{runId}/cancel": {
              post: {
                operationId: "cancelRun",
                summary: "Cancel an in-progress run",
                description:
                  "Stops an in-progress run. A completed run is unaffected. This is a write operation.",
                parameters: [runIdParameter],
                responses: idResponse,
              },
            },
            "/api/v1/runs/{runId}/replay": {
              post: {
                operationId: "replayRun",
                summary: "Replay a run with its original payload and options",
                description:
                  "Creates a new run in the same environment and can repeat external side effects. This projection replays unchanged; it does not accept overrides or retry automatically.",
                parameters: [runIdParameter],
                responses: idResponse,
              },
            },
          },
        },
      },
      authentication: { type: "bearer" },
      guidance: {
        prerequisites: [
          {
            id: "environment-key",
            text: "Create an environment API key in the intended Trigger.dev project's API Keys settings. Choose the narrowest preset and task restrictions that allow the operations you need. Use a separate key and Connection for each project environment; personal access tokens and public keys do not support this complete tool set.",
            values: [],
            documentation: documentation[0],
          },
        ],
        steps: [
          {
            id: "save-key",
            text: "Paste the environment API key into this Connection's protected token field or supply it through CLI private input. Label the intended project and environment, then grant only intended tools through Access Groups.",
            values: [],
            documentation: documentation[0],
          },
        ],
        caveats: [
          "This is Patchbay's HTTP API integration. Trigger.dev's official MCP uses a local CLI process and has additional setup and deployment tools.",
          "Trigger, cancel and replay modify runs. Triggering or replaying may cause external side effects and charges. Provider key restrictions and Patchbay tool permissions both apply; only the Owner establishes Read-only classification.",
          "Connection labels do not verify project or environment identity. A key's permissions may change at Trigger.dev. Check the intended environment before allowing writes.",
          "Run payloads, results and traces may contain private data. Pagination is explicit. Default environment branches only; preview or development branch targeting and self-hosted endpoints need a separate reviewed local definition.",
          "Replace revoked or expired API keys through Connection settings. Disconnecting locally does not revoke the key at Trigger.dev. Setup and probing do not trigger tasks or verify real account access.",
        ],
        documentation,
      },
    },
  ],
} satisfies ProviderDefinition;
