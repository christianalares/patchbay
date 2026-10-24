import type { ProviderDefinition } from "@patchbay/contracts";

const documentation = [
  {
    label: "Internal integration provisioning and page grants",
    url: "https://developers.notion.com/guides/get-started/internal-connections",
  },
  {
    label: "Connection capabilities",
    url: "https://developers.notion.com/reference/capabilities",
  },
  {
    label: "API versioning",
    url: "https://developers.notion.com/reference/versioning",
  },
  {
    label: "Search shared page titles",
    url: "https://developers.notion.com/reference/post-search",
  },
  {
    label: "Retrieve a page",
    url: "https://developers.notion.com/reference/retrieve-a-page",
  },
  {
    label: "Retrieve block children",
    url: "https://developers.notion.com/reference/get-block-children",
  },
  {
    label: "Replace an internal integration token",
    url: "https://developers.notion.com/guides/get-started/handling-api-keys",
  },
  {
    label: "Pagination and response limits",
    url: "https://developers.notion.com/reference/intro",
  },
];

const versionParameter = {
  name: "Notion-Version",
  in: "header",
  required: true,
  style: "simple",
  explode: false,
  schema: { type: "string", enum: ["2026-03-11"] },
};
const listResponse = {
  description:
    "One page of results; subsequent cursors require explicit calls.",
  content: {
    "application/json": {
      schema: {
        type: "object",
        required: ["results", "has_more", "next_cursor"],
        properties: {
          results: {
            type: "array",
            items: { type: "object", additionalProperties: true },
          },
          has_more: { type: "boolean" },
          next_cursor: { type: ["string", "null"] },
        },
        additionalProperties: true,
      },
    },
  },
};

// Release-owned supported projection, reviewed 2026-10-24 against the links above.
// The catalog records release, seed digest and the complete definition digest.
export const notionDefinition = {
  schemaVersion: 1,
  providerId: "notion",
  revision: 1,
  name: "Notion",
  summary:
    "Read shared page titles, page metadata and one level of block children with a separately provisioned internal integration. Bounded Patchbay REST projection; actual intended workspace/page grants require H2 verification.",
  documentation,
  setups: [
    {
      id: "internal-rest",
      profile: "openapi-json-v1",
      requires: ["openapi-3.1"],
      target: {
        baseUrl: "https://api.notion.com/v1",
        securityScheme: "NotionInternalToken",
        securitySelections: {},
        document: {
          openapi: "3.1.1",
          info: {
            title: "Patchbay Notion read projection",
            version: "1",
            description:
              "Manually maintained Patchbay revision 1, reviewed 2026-10-24 against official Notion references. API 2026-03-11. Partial response-envelope validation preserves additive rich JSON under global byte/depth limits. Not an official Notion schema or full semantic validation. No full-text search, database queries, writes, comments, users, implicit pagination, recursion or secondary fetches.",
          },
          servers: [{ url: "https://api.notion.com/v1" }],
          components: {
            securitySchemes: {
              NotionInternalToken: { type: "http", scheme: "bearer" },
            },
          },
          security: [{ NotionInternalToken: [] }],
          paths: {
            "/search": {
              post: {
                operationId: "searchSharedPageTitles",
                summary: "Search titles of pages shared with this integration",
                description:
                  "Page-title search, not full-text workspace search. Request subsequent cursors explicitly. Read intent is a hint; only the Owner establishes Read-only classification.",
                parameters: [versionParameter],
                requestBody: {
                  required: true,
                  content: {
                    "application/json": {
                      schema: {
                        type: "object",
                        required: ["filter"],
                        properties: {
                          filter: {
                            type: "object",
                            required: ["property", "value"],
                            properties: {
                              property: { type: "string", enum: ["object"] },
                              value: { type: "string", enum: ["page"] },
                            },
                            additionalProperties: false,
                          },
                          query: { type: "string" },
                          start_cursor: { type: "string" },
                          page_size: {
                            type: "integer",
                            minimum: 1,
                            maximum: 100,
                          },
                        },
                        additionalProperties: false,
                      },
                    },
                  },
                },
                responses: { "200": listResponse },
              },
            },
            "/pages/{page_id}": {
              get: {
                operationId: "retrieveSharedPage",
                summary: "Read a page granted to this integration",
                description:
                  "Returns page metadata and rich properties; page content needs explicit block-children calls. Provider grants can change externally. Only the Owner establishes Read-only classification.",
                parameters: [
                  versionParameter,
                  {
                    name: "page_id",
                    in: "path",
                    required: true,
                    style: "simple",
                    explode: false,
                    schema: { type: "string", minLength: 1 },
                  },
                ],
                responses: {
                  "200": {
                    description:
                      "Page envelope with preserved rich properties.",
                    content: {
                      "application/json": {
                        schema: {
                          type: "object",
                          required: ["object", "id"],
                          properties: {
                            object: { type: "string", enum: ["page"] },
                            id: { type: "string" },
                            properties: {
                              type: "object",
                              additionalProperties: true,
                            },
                          },
                          additionalProperties: true,
                        },
                      },
                    },
                  },
                },
              },
            },
            "/blocks/{block_id}/children": {
              get: {
                operationId: "retrieveSharedBlockChildren",
                summary: "Read one page of one level of block children",
                description:
                  "Nested blocks and subsequent cursors require separate explicit calls. No recursion or linked-resource fetch. Only the Owner establishes Read-only classification.",
                parameters: [
                  versionParameter,
                  {
                    name: "block_id",
                    in: "path",
                    required: true,
                    style: "simple",
                    explode: false,
                    schema: { type: "string", minLength: 1 },
                  },
                  {
                    name: "start_cursor",
                    in: "query",
                    style: "form",
                    explode: true,
                    schema: { type: "string" },
                  },
                  {
                    name: "page_size",
                    in: "query",
                    style: "form",
                    explode: true,
                    schema: { type: "integer", minimum: 1, maximum: 100 },
                  },
                ],
                responses: { "200": listResponse },
              },
            },
          },
        },
      },
      authentication: { type: "bearer" },
      guidance: {
        prerequisites: [
          {
            id: "workspace-owner",
            text: "A Workspace Owner must provision an internal integration in each intended Notion workspace. Ordinary membership is insufficient. Private and Work are unverified operator labels.",
            values: [],
            documentation: documentation[0],
          },
          {
            id: "distinct-integrations",
            text: "Create distinct internal integrations for Private and Work. Enable only Read content; no write, comment or user-information capability is needed.",
            values: [],
            documentation: documentation[1],
          },
        ],
        steps: [
          {
            id: "page-grants",
            text: "Grant only the intended page roots through Content access or the page Connections control. Review descendants, future children and overlapping parent grants. Record safe workspace/integration identifiers and intended roots independently for each Connection.",
            values: [],
            documentation: documentation[0],
          },
          {
            id: "protected-token",
            text: "Paste this integration's token only into the protected Owner form or CLI private input for this Connection. This is a static internal REST Bearer token; it needs no OAuth app, callback or refresh endpoint. Hosted MCP tokens are not REST tokens.",
            values: ["origin"],
            documentation: documentation[6],
          },
          {
            id: "explicit-reads",
            text: 'Supply headers {"Notion-Version":"2026-03-11"} on every call. Search requires body.filter {"property":"object","value":"page"}. Explicitly call a known page and its block children through the intended Connection; test a deliberately unshared page separately. Setup/probe never invokes a provider tool.',
            values: [],
            documentation: documentation[3],
          },
        ],
        caveats: [
          "Page roots are provider-side grants, not a Patchbay page-ID policy. Parent/descendant and future-child access can overlap or change externally. Reusing one token gives both Connections the same remote authority; distinct local IDs/grants alone do not isolate page trees.",
          "401 requires checking/replacing the token; 403 requires reviewing Read content and resource grants. An unshared page may return 404. No tool is retried and no other Connection's credential is substituted.",
          "Notion's Refresh action replaces an internal token. Replace every saved copy externally; no OAuth refresh continuity is promised. Local delete/disconnect is not provider revocation.",
          "Only page-title search, page retrieval and one level/page of block children are supported. Request subsequent cursors/children explicitly. Partial response-envelope validation preserves rich JSON within global byte/depth limits.",
          "Read descriptions are hints; only the Owner establishes Read-only classification. Names and catalog presence do not verify workspace identity, account eligibility or grants.",
          "Real intended workspace/integration/page-root and two-account isolation evidence remains H2 #37. If a workspace denies internal integrations, that acceptance remains unmet; do not silently fall back to PAT, public OAuth or hosted MCP.",
        ],
        documentation,
      },
    },
  ],
} satisfies ProviderDefinition;
