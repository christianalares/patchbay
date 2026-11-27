import { once } from "node:events";
import { createServer, type IncomingHttpHeaders } from "node:http";
import { providerDefinitionSchema } from "@patchbay/contracts";
import type { Page } from "@playwright/test";
import { z } from "zod";
import { controlledClient } from "./consumer-client.js";
import { consumerInstallation } from "./consumer-installation.js";
import { expect } from "./installation.js";
import { updateRpc } from "./provider-updates.js";
import { externalSearchItems } from "./search-inventory.js";

export const notionHeaders = { "Notion-Version": "2026-03-11" };
export const pageFilter = { property: "object", value: "page" };
export const privateToken = "notion-private-token-canary";
export const workToken = "notion-work-token-canary";
export const replacementToken = "notion-work-replacement-token-canary";
const searchItems = z.array(
  z.object({
    connectionId: z.string(),
    toolId: z.string(),
    toolName: z.string(),
    definitionFingerprint: z.string(),
  }),
);

export async function notionFixture() {
  const requests: {
    method: string;
    url: string;
    headers: IncomingHttpHeaders;
    body: string;
  }[] = [];
  const controls = { status: 200, loseResult: false, body: null as unknown };
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) {
      body += chunk;
    }
    requests.push({
      method: request.method ?? "",
      url: request.url ?? "",
      headers: request.headers,
      body,
    });
    if (controls.loseResult) {
      response.destroy();
      return;
    }
    const authorization = request.headers.authorization;
    const label =
      authorization === `Bearer ${privateToken}`
        ? "private"
        : [workToken, replacementToken].some(
              (token) => authorization === `Bearer ${token}`,
            )
          ? "work"
          : null;
    const url = new URL(request.url ?? "/", "http://fixture.invalid");
    const id = decodeURIComponent(url.pathname.split("/")[3] ?? "");
    const allowed =
      label &&
      (id === `${label}-root` ||
        id === `${label}-root +` ||
        id === `${label}-nested` ||
        id === "overlap-child");
    const status = !label
      ? 401
      : controls.status !== 200
        ? controls.status
        : ["/v1/search", "/v1/users/me"].includes(url.pathname) || allowed
          ? 200
          : 404;
    const page = (pageId: string) => {
      return {
        object: "page",
        id: pageId,
        workspace_marker: `${label}-workspace`,
        in_trash: false,
        properties: {
          title: {
            type: "title",
            title: [
              {
                plain_text: `${label}-page-content-canary`,
                text: { content: "Rich title" },
              },
            ],
          },
        },
        future_provider_field: { preserve: [null, true, "rich-json"] },
      };
    };
    let output: unknown;
    if (status !== 200) {
      output = {
        object: "error",
        status,
        message: "provider-error-body-content-canary",
        code: status === 404 ? "object_not_found" : "restricted_resource",
      };
    } else if (controls.body !== null) {
      output = controls.body;
    } else if (url.pathname === "/v1/users/me") {
      output = {
        object: "user",
        type: "bot",
        id: "8f68c5b7-6b76-4df4-8a77-bb31ab31b530",
      };
    } else if (url.pathname === "/v1/search") {
      const input = JSON.parse(body);
      output = {
        object: "list",
        results: [page(input.start_cursor ? "overlap-child" : `${label}-root`)],
        has_more: !input.start_cursor,
        next_cursor: input.start_cursor ? null : `${label}-cursor +`,
      };
    } else if (url.pathname.startsWith("/v1/pages/")) {
      output = page(id);
    } else {
      const second = url.searchParams.has("start_cursor");
      output = {
        object: "list",
        results: [
          {
            object: "block",
            id: `${label}-nested`,
            has_children: !second,
            type: "paragraph",
            paragraph: {
              rich_text: [
                { text: { content: `${label}-block-content-canary` } },
              ],
            },
          },
        ],
        has_more: !second && id !== `${label}-nested`,
        next_cursor:
          !second && id !== `${label}-nested` ? `${label}-blocks +` : null,
      };
    }
    response
      .writeHead(status, { "Content-Type": "application/json" })
      .end(JSON.stringify(output));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Missing fixture address");
  }
  return {
    endpoint: `http://127.0.0.1:${address.port}/v1`,
    requests,
    controls,
    async close() {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
    },
  };
}

export async function notionHarness(
  installation: Parameters<typeof consumerInstallation>[0],
  page: Page,
) {
  const app = await consumerInstallation(installation);
  const upstream = await notionFixture();
  async function request(path: string, input?: unknown, method?: string) {
    const response = await fetch(
      `${installation.url}/api/management/v1/${path}`,
      {
        method: method ?? (input === undefined ? "GET" : "POST"),
        headers: app.headers,
        ...(input === undefined ? {} : { body: JSON.stringify(input) }),
      },
    );
    const body = await response.json();
    return { status: response.status, body };
  }
  const catalog = await request("catalog");
  const released = catalog.body.providers.find(
    (entry: { origin: string; providerId: string }) => {
      return entry.origin === "bundled" && entry.providerId === "notion";
    },
  );
  expect(released?.status).toBe("compatible");
  const selection = {
    origin: "bundled",
    providerId: "notion",
    revision: released.revision,
    digest: released.digest,
  };
  const forked = await request("catalog/local/fork", selection);
  expect(forked.status).toBe(200);
  const rawDefinition: unknown = JSON.parse(forked.body.definitionJson);
  const definition = providerDefinitionSchema.parse(rawDefinition);
  const setup = definition.setups.find((entry) => entry.id === "internal-rest");
  if (!setup || !("document" in setup.target)) {
    throw new Error("Missing released OpenAPI setup");
  }
  definition.setups = [setup];
  // Labelled test-only Owner fork: replace only the two destination URL fields.
  // All authored operations/authentication/request/response/guidance data is retained.
  setup.target.baseUrl = upstream.endpoint;
  setup.target.document.servers = [{ url: upstream.endpoint }];
  const rebound = await request(
    `catalog/local/import?providerId=${forked.body.providerId}&revision=1`,
    definition,
  );
  expect(rebound.status, JSON.stringify(rebound.body)).toBe(200);
  expect(rebound.body.provenance.parent).toEqual(selection);
  const provider = rebound.body;
  async function create(name: string, secret: string) {
    const input = {
      origin: "local",
      providerId: provider.providerId,
      revision: provider.revision,
      digest: provider.digest,
      setupId: "internal-rest",
      name,
      network: "internal",
      allowPlaintextCredentials: true,
      acknowledgeStale: false,
      account: `${name}: unverified fixture integration`,
      resource: `${name}: separately shared fixture roots`,
      secret,
    };
    const preview = await request("catalog/create/preview", input);
    expect(preview.status).toBe(200);
    const created = await request("catalog/create", {
      ...input,
      confirmation: preview.body.confirmation,
    });
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    return created.body;
  }
  const work = await create("Notion Work", workToken);
  const personal = await create("Notion Private", privateToken);
  async function grant(group: { id: string }, id: string, mode = "all") {
    const current = await request(`access-groups/${group.id}`);
    const granted = await request(
      `access-groups/${group.id}/grants/${id}`,
      { revision: current.body.revision, mode },
      "PUT",
    );
    expect(granted.status).toBe(200);
  }
  const both = await app.group("Both Notion integrations");
  await grant(both, work.id);
  await grant(both, personal.id);
  const client = await controlledClient(installation.url);
  const tokens = await client.enroll(page, both.resource, both.password);
  const rpc = (name: string, args: unknown = {}) => {
    return updateRpc(both.resource, tokens.access_token, name, args);
  };
  async function items() {
    const result = await rpc("patchbay.search");
    expect(result.result, JSON.stringify(result)).toBeDefined();
    return externalSearchItems(
      searchItems.parse(result.result.structuredContent.items),
    );
  }
  async function item(connectionId: string, method: string, path: string) {
    const inventory = await items();
    const found = inventory.find((tool) => {
      return (
        tool.connectionId === connectionId &&
        tool.toolName === JSON.stringify(["openapi", method, path])
      );
    });
    expect(found).toBeDefined();
    if (!found) {
      throw new Error("Missing Notion operation");
    }
    return found;
  }
  return {
    ...app,
    upstream,
    request,
    provider,
    released,
    create,
    work,
    personal,
    both,
    client,
    tokens,
    rpc,
    items,
    item,
    grant,
    call(tool: Awaited<ReturnType<typeof item>>, args: unknown) {
      return rpc("patchbay.call", {
        connectionId: tool.connectionId,
        toolId: tool.toolId,
        definitionFingerprint: tool.definitionFingerprint,
        arguments: args,
      });
    },
    async replaceWorkToken(secret: string) {
      const current = await request(`connections/${work.id}`);
      const {
        id,
        revision,
        name,
        providerName,
        adapter,
        endpoint,
        network,
        allowPlaintextCredentials,
        protocolVersion,
        securityScheme,
        securitySelections,
      } = current.body;
      const edited = await request(
        `connections/${work.id}`,
        {
          id,
          revision,
          name,
          providerName,
          adapter,
          endpoint,
          network,
          allowPlaintextCredentials,
          protocolVersion,
          securityScheme,
          securitySelections,
          credential: { type: "bearer", secret },
        },
        "PATCH",
      );
      expect(edited.status, JSON.stringify(edited.body)).toBe(200);
      return edited.body;
    },
    async close() {
      await app.server.stop();
      await client.close();
      await upstream.close();
    },
  };
}
