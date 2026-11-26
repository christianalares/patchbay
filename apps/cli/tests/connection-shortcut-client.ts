import { createHash } from "node:crypto";
import { tryCatch } from "@patchbay/utils";
import { z } from "zod";
import { rpc } from "./connection-shortcut-fixture.js";

const uuid = z.uuid().regex(/^[0-9a-f-]+$/);
export const shortcutName = z
  .string()
  .max(64)
  .regex(/^pbc-[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const digest = z.string().regex(/^[a-f0-9]{64}$/);
const revision = z.string().regex(/^sha256:[a-f0-9]{64}$/);
export const entrySchema = z.strictObject({
  kind: z.literal("connection-shortcut"),
  connectionId: uuid,
  connectionName: z.string(),
  name: shortcutName,
  revision,
});
const catalogFields = {
  version: z.literal(1),
  installationId: uuid,
  groupId: uuid,
  groupName: z.string(),
  entries: z.array(entrySchema),
};
export const catalogSchema = z.strictObject(catalogFields);
const catalogPage = z.discriminatedUnion("complete", [
  z.strictObject({ ...catalogFields, complete: z.literal(true) }),
  z.strictObject({
    ...catalogFields,
    complete: z.literal(false),
    nextCursor: z.string().min(1),
  }),
]);
const bundleSchema = entrySchema.extend({
  version: z.literal(1),
  installationId: uuid,
  files: z.tuple([
    z.strictObject({
      path: z.literal("SKILL.md"),
      encoding: z.literal("utf-8"),
      content: z.string(),
    }),
  ]),
});
const toolTarget = z.object({ connectionId: uuid, toolId: uuid });
const discovery = z.object({
  items: z.array(toolTarget.extend({ toolName: z.string() })),
});
const definition = toolTarget.extend({
  toolName: z.string(),
  definitionFingerprint: revision,
  description: z.string(),
  untrusted: z.boolean(),
  classification: z.object({ value: z.string(), provenance: z.string() }),
  inputSchema: z.object({
    properties: z.record(z.string(), z.unknown()).optional(),
    required: z.array(z.string()).optional(),
  }),
});
const listedTools = z.object({
  tools: z.array(z.object({ name: z.string(), description: z.string() })),
});
const successResponse = z.object({
  result: z.record(z.string(), z.unknown()),
});
const errorResponse = z.object({
  error: z.object({
    data: z.object({
      code: z.string(),
      mayHaveExecuted: z.boolean().optional(),
    }),
  }),
});

export type Catalog = z.infer<typeof catalogSchema>;
export type CatalogEntry = z.infer<typeof entrySchema>;
type Selection = {
  group?: string;
  query: string;
  arguments: Record<string, unknown>;
};
type InvocationEndpoint = {
  endpoint: string;
  bootstrap(prompt: string): Promise<{ catalog(): Promise<Catalog> }>;
  prepare(
    connectionId: string,
    query: string,
  ): Promise<
    | ((args: Selection["arguments"]) => Promise<Record<string, unknown>>)
    | undefined
  >;
};

export function hash(bytes: string | Buffer) {
  return createHash("sha256").update(bytes).digest("hex");
}

export function groupResource(resource: string) {
  const path = resource.match(/^https?:\/\/[^/?#\\@\s]+\/mcp\/([^/?#]+)$/i);
  const endpoint = new URL(resource);
  const groupId = uuid.parse(path?.[1]);
  if (
    endpoint.username ||
    endpoint.password ||
    endpoint.pathname !== `/mcp/${groupId}` ||
    endpoint.href !== `${endpoint.origin}/mcp/${groupId}`
  ) {
    throw new Error("Expected a configured Patchbay group resource URL");
  }
  return { url: endpoint.href, groupId };
}

export function isHarnessEndpoint(endpoint: string) {
  return /^harness:[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(endpoint);
}

export function shortcutClient(
  resource: string,
  token: string,
  options?: {
    afterCatalogPage?: (complete: boolean) => Promise<void>;
    transport?: typeof rpc;
    server?: { key: string; resourceVerified: boolean };
  },
) {
  const { url, groupId } = groupResource(resource);
  const server = options?.server;
  const alias = server ? `harness:${server.key}` : undefined;
  if (alias && !isHarnessEndpoint(alias)) {
    throw new Error("Expected a stable harness server key");
  }
  const endpoint = server?.resourceVerified === false && alias ? alias : url;
  const transport = options?.transport ?? rpc;

  async function request(name: string, args = {}) {
    const { status, body } = await transport(url, token, name, args);
    const failure = errorResponse.safeParse(body);
    const success = successResponse.safeParse(body);
    if (status !== 200 || failure.success || !success.success) {
      const error = failure.data?.error.data;
      throw Object.assign(
        new Error(error?.code ?? `Patchbay MCP request failed (${status})`),
        { code: error?.code, mayHaveExecuted: error?.mayHaveExecuted },
      );
    }

    return success.data.result;
  }

  async function search(args: { query: string; connectionId?: string }) {
    const result = await request("patchbay.search", args);
    return discovery.parse(result.structuredContent).items;
  }

  async function describe(target: z.infer<typeof toolTarget>) {
    const result = await request("patchbay.describe", toolTarget.parse(target));
    return definition.parse(result.structuredContent);
  }

  function call(
    tool: z.infer<typeof definition>,
    args: Record<string, unknown>,
  ) {
    return request("patchbay.call", {
      connectionId: tool.connectionId,
      toolId: tool.toolId,
      definitionFingerprint: tool.definitionFingerprint,
      arguments: args,
    });
  }

  let cachedQuery: string | undefined;
  async function bootstrap(prompt: string) {
    if (!cachedQuery) {
      const result = await request("tools/list");
      const { tools } = listedTools.parse(result);
      const searchTool = tools.find((tool) => tool.name === "patchbay.search");
      cachedQuery = searchTool?.description.match(/exact query "([^"]+)"/)?.[1];
    }
    const query = cachedQuery;
    if (!query || prompt !== `sync ${query}`) {
      throw new Error("The prompt did not identify an advertised sync entry");
    }

    const operations = await search({ query });
    const listTarget = operations.find(
      (tool) => tool.toolName === "skills.list",
    );
    const getTarget = operations.find((tool) => tool.toolName === "skills.get");
    if (!listTarget || !getTarget) {
      throw new Error("Patchbay did not advertise both shortcut operations");
    }

    const list = await describe(listTarget);
    const get = await describe(getTarget);
    if (
      [list, get].some((tool) => {
        return (
          tool.untrusted ||
          tool.classification.provenance !== "release" ||
          tool.classification.value !== "read-only"
        );
      })
    ) {
      throw new Error("Expected first-party shortcut operations");
    }
    const description = list.description;
    if (
      !description.startsWith(`# Sync ${query}\n`) ||
      !description.includes("## Local state (version 1)") ||
      !description.includes("## Reconcile managed paths") ||
      !description.includes("## Publish and resume safely") ||
      !description.includes("`directoryIdentity`") ||
      !description.includes("`stage`")
    ) {
      throw new Error(
        "skills.list did not publish the version 1 sync instructions",
      );
    }

    function localPath(label: string) {
      const row = description
        .split("\n")
        .find((line) => line.startsWith(`| ${label} | `));
      const path = row?.match(/`([^`]+)`/)?.[1];
      if (!path) {
        throw new Error(`skills.list did not publish a ${label} path`);
      }
      return path;
    }

    // This fixture exercises page boundaries even with a small live catalog.
    if (
      !list.inputSchema.properties?.limit ||
      !list.inputSchema.properties.cursor ||
      get.inputSchema.required?.slice().sort().join(",") !==
        "connectionId,revision"
    ) {
      throw new Error(
        "skills.list or skills.get advertised unexpected arguments",
      );
    }
    async function readCatalog(): Promise<Catalog> {
      const entries: CatalogEntry[] = [];
      const cursors = new Set<string>();
      let cursor: string | undefined;
      let identity: string | undefined;
      do {
        const result = await call(list, {
          limit: 1,
          ...(cursor ? { cursor } : {}),
        });
        const page = catalogPage.parse(result.structuredContent);
        const pageIdentity = JSON.stringify([
          page.installationId,
          page.groupId,
          page.groupName,
        ]);
        if (
          (endpoint === url && page.groupId !== groupId) ||
          (identity && identity !== pageIdentity)
        ) {
          throw new Error("Catalog identity changed during listing");
        }
        identity = pageIdentity;
        entries.push(...page.entries);
        await options?.afterCatalogPage?.(page.complete);
        if (page.complete) {
          return {
            version: page.version,
            installationId: page.installationId,
            groupId: page.groupId,
            groupName: page.groupName,
            entries,
          };
        }
        cursor = page.nextCursor;
        if (cursors.has(cursor)) {
          throw new Error("Catalog cursor repeated");
        }
        cursors.add(cursor);
      } while (cursor);
      throw new Error("Catalog did not reach a complete page");
    }

    return {
      description,
      settingsPath: localPath("Settings"),
      settingsExample: readExample(description, "yaml").concat("\n"),
      manifestName: localPath("Manifest"),
      journalName: localPath("Pending journal"),
      manifestExample: readManifestExample(description),
      async catalog() {
        const [error, catalog] = await tryCatch(readCatalog);
        if (!error) {
          return catalog;
        }
        if (error.message !== "SKILL_CATALOG_CHANGED") {
          throw error;
        }
        return readCatalog();
      },
      async bundle(catalog: Catalog, entry: CatalogEntry) {
        const result = await call(get, {
          connectionId: entry.connectionId,
          revision: entry.revision,
        });
        const bundle = bundleSchema.parse(result.structuredContent);
        const content = bundle.files[0].content;
        if (
          bundle.installationId !== catalog.installationId ||
          bundle.connectionId !== entry.connectionId ||
          bundle.name !== entry.name ||
          bundle.revision !== entry.revision ||
          `sha256:${hash(content)}` !== entry.revision ||
          !content.startsWith(`---\nname: ${entry.name}\n`) ||
          !content.includes(
            `Patchbay installation ID: \`${catalog.installationId}\`\n`,
          ) ||
          !content.includes(`Connection ID: \`${entry.connectionId}\`\n`)
        ) {
          throw new Error(
            "Bundle did not match its catalog identity and revision",
          );
        }
        return content;
      },
    };
  }

  async function prepare(connectionId: string, query: string) {
    const items = await search({ query, connectionId });
    const permitted = items.find((item) => item.connectionId === connectionId);
    if (permitted) {
      const tool = await describe(permitted);
      return (args: Selection["arguments"]) => call(tool, args);
    }
  }

  return {
    endpoint,
    verifiedAlias: server?.resourceVerified ? alias : undefined,
    bootstrap,
    prepare,
    use(
      content: string,
      selection: Selection,
      others: readonly InvocationEndpoint[] = [],
    ) {
      return invokeShortcut(
        [{ endpoint, bootstrap, prepare }, ...others],
        content,
        selection,
      );
    },
  };
}

async function invokeShortcut(
  endpoints: readonly InvocationEndpoint[],
  content: string,
  selection: Selection,
) {
  const installationId = uuid.parse(
    content.match(/^Patchbay installation ID: `([^`]+)`$/m)?.[1],
  );
  const connectionId = uuid.parse(
    content.match(/^Connection ID: `([^`]+)`$/m)?.[1],
  );
  if (
    !content.includes("## Use this shortcut") ||
    !content.includes("`patchbay.search` with `connectionId`") ||
    !content.includes("`patchbay.describe`") ||
    !content.includes("`patchbay.call`") ||
    !content.includes("avoid automatic retries or rerouting")
  ) {
    throw new Error(
      "The shortcut did not publish scoped invocation instructions",
    );
  }

  const confirmed: { client: InvocationEndpoint; catalog: Catalog }[] = [];
  const visited = new Set<string>();
  for (const client of endpoints) {
    if (visited.has(client.endpoint)) {
      continue;
    }
    visited.add(client.endpoint);
    const [error, catalog] = await tryCatch(async () => {
      const instructions = await client.bootstrap("sync Patchbay skills");
      return instructions.catalog();
    });
    if (!error && catalog.installationId === installationId) {
      confirmed.push({ client, catalog });
    }
  }

  let groupId = selection.group;
  if (groupId !== undefined && !uuid.safeParse(groupId).success) {
    const matches = new Set(
      confirmed
        .filter(({ catalog }) => catalog.groupName === selection.group)
        .map(({ catalog }) => catalog.groupId),
    );
    if (matches.size > 1) {
      throw new Error(
        "Multiple Access Groups have that label. Select a group by ID.",
      );
    }
    groupId = matches.values().next().value;
    if (!groupId) {
      throw new Error("No confirmed endpoint for this shortcut and group");
    }
  }
  const candidates = confirmed.filter(({ catalog }) => {
    return (
      (groupId === undefined || catalog.groupId === groupId) &&
      catalog.entries.some((entry) => entry.connectionId === connectionId)
    );
  });
  if (candidates.length === 0) {
    throw new Error("No confirmed endpoint for this shortcut and group");
  }

  let failure = new Error("No permitted tool for this Connection");
  for (const { client } of candidates) {
    const [prepareError, dispatch] = await tryCatch(() =>
      client.prepare(connectionId, selection.query),
    );
    if (prepareError) {
      failure = prepareError;
      continue;
    }
    if (!dispatch) {
      continue;
    }
    const [callError, result] = await tryCatch(() =>
      dispatch(selection.arguments),
    );
    if (!callError) {
      return result;
    }
    if (
      ("mayHaveExecuted" in callError && callError.mayHaveExecuted === true) ||
      !(
        "code" in callError &&
        (callError.code === "TOOL_UNAVAILABLE" ||
          callError.code === "TOOL_DEFINITION_CHANGED")
      )
    ) {
      throw callError;
    }
    failure = callError;
  }
  throw failure;
}

function readManifestExample(description: string) {
  const decoded: unknown = JSON.parse(readExample(description, "json"));
  const record = z.record(z.string(), z.unknown());
  return z
    .looseObject({
      endpoints: z.record(z.string(), record),
      installed: z.record(z.string(), record),
    })
    .parse(decoded);
}

function readExample(description: string, format: "yaml" | "json") {
  const fenced = new RegExp(`^\`\`\`${format}\\n([\\s\\S]*?)\\n\`\`\`$`, "m");
  const example = description.match(fenced)?.[1];
  if (!example) {
    throw new Error(`skills.list did not publish the ${format} format`);
  }
  return example;
}
