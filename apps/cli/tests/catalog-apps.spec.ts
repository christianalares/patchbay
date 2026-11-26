import { providerDefinitionSchema } from "@patchbay/contracts";
import { z } from "zod";
import { controlledClient } from "./consumer-client.js";
import { consumerInstallation } from "./consumer-installation.js";
import { expect, test } from "./installation.js";
import { updateRpc } from "./provider-updates.js";
import { externalSearchItems } from "./search-inventory.js";
import { upstreamFixture } from "./upstream.js";

const savedSchema = z.object({ id: z.string(), revision: z.number() });
const inventorySchema = z.array(
  z.object({
    connectionId: z.string(),
    toolId: z.string(),
    toolName: z.string(),
    definitionFingerprint: z.string(),
  }),
);

test("bundled native GitHub and Supabase MCP recipes keep discovery and invocation credentials separate", async ({
  installation,
  page,
}) => {
  const app = await consumerInstallation(installation);
  const upstream = await upstreamFixture();
  const client = await controlledClient(installation.url);
  const tool = {
    name: "read_source",
    inputSchema: { type: "object", properties: {} },
  };
  upstream.controls.scopedTools = {
    "Bearer github-private-token-canary": [tool],
    "Bearer supabase-private-token-canary": [tool],
  };
  async function request(path: string, input?: unknown, method?: string) {
    const response = await fetch(
      `${installation.url}/api/management/v1/${path}`,
      {
        method: method ?? (input ? "POST" : "GET"),
        headers: app.headers,
        ...(input ? { body: JSON.stringify(input) } : {}),
      },
    );
    const body: unknown = await response.json();
    expect(response.status, JSON.stringify(body)).toBe(200);
    return body;
  }
  try {
    const catalog = z
      .object({
        providers: z.array(
          z.object({
            origin: z.string(),
            providerId: z.string(),
            revision: z.number(),
            digest: z.string(),
            status: z.string(),
          }),
        ),
      })
      .parse(await request("catalog"));
    const group = await app.group("Native apps");
    const cases: { id: string; provider: string }[] = [];
    for (const [providerId, endpoint] of [
      ["github", "https://api.githubcopilot.com/mcp/"],
      ["supabase", "https://mcp.supabase.com/mcp"],
    ] as const) {
      const released = catalog.providers.find(
        (entry) =>
          entry.origin === "bundled" && entry.providerId === providerId,
      );
      expect(released?.status).toBe("compatible");
      if (!released) {
        throw new Error(`Missing ${providerId}`);
      }
      const fork = z
        .object({ providerId: z.string(), definitionJson: z.string() })
        .parse(
          await request("catalog/local/fork", {
            origin: "bundled",
            providerId,
            revision: released.revision,
            digest: released.digest,
          }),
        );
      const definition = providerDefinitionSchema.parse(
        JSON.parse(fork.definitionJson),
      );
      const setup = definition.setups[0];
      if (!setup || !("url" in setup.target)) {
        throw new Error("Missing native MCP setup");
      }
      expect(setup.target.url).toBe(endpoint);
      expect(setup.authentication.type).toBe("bearer");
      setup.target.url = upstream.endpoint;
      const local = z
        .object({
          providerId: z.string(),
          revision: z.number(),
          digest: z.string(),
        })
        .parse(
          await request(
            `catalog/local/import?providerId=${fork.providerId}&revision=1`,
            definition,
          ),
        );
      const input = {
        origin: "local",
        ...local,
        setupId: "hosted-mcp",
        name: `${providerId} fixture`,
        account: "Controlled account",
        resource: "Controlled resource",
        network: "internal",
        allowPlaintextCredentials: true,
        acknowledgeStale: false,
        secret: `${providerId}-private-token-canary`,
      };
      const preview = z
        .object({ confirmation: z.string() })
        .parse(await request("catalog/create/preview", input));
      const connection = savedSchema.parse(
        await request("catalog/create", {
          ...input,
          confirmation: preview.confirmation,
        }),
      );
      await request(`connections/${connection.id}/probe`, {});
      const current = savedSchema.parse(
        await request(`access-groups/${group.id}`),
      );
      await request(
        `access-groups/${group.id}/grants/${connection.id}`,
        { revision: current.revision, mode: "all" },
        "PUT",
      );
      cases.push({ id: connection.id, provider: providerId });
      expect(JSON.stringify(await request("catalog"))).not.toContain(
        input.secret,
      );
    }
    const tokens = await client.enroll(page, group.resource, group.password);
    const search = await updateRpc(
      group.resource,
      tokens.access_token,
      "patchbay.search",
    );
    const items = externalSearchItems(
      inventorySchema.parse(search.result?.structuredContent.items),
    );
    expect(items).toHaveLength(2);
    for (const entry of cases) {
      const item = items.find((tool) => tool.connectionId === entry.id);
      if (!item) {
        throw new Error(`Missing ${entry.provider} tool`);
      }
      const result = await updateRpc(
        group.resource,
        tokens.access_token,
        "patchbay.call",
        {
          connectionId: entry.id,
          toolId: item.toolId,
          definitionFingerprint: item.definitionFingerprint,
          arguments: {},
        },
      );
      expect(result.result).toBeDefined();
      expect(upstream.calls.at(-1)).toMatchObject({
        method: "tools/call",
        toolName: "read_source",
        authorization: `Bearer ${entry.provider}-private-token-canary`,
        cookie: undefined,
      });
    }
  } finally {
    await client.close();
    await upstream.close();
    await app.server.stop();
  }
});
