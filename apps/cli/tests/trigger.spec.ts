import { once } from "node:events";
import { createServer } from "node:http";
import { providerDefinitionSchema } from "@patchbay/contracts";
import { z } from "zod";
import { controlledClient } from "./consumer-client.js";
import { consumerInstallation } from "./consumer-installation.js";
import { expect, test } from "./installation.js";
import { updateRpc } from "./provider-updates.js";
import { externalSearchItems } from "./search-inventory.js";

const environmentKey = "tr_dev_sk_patchbay-fixture-canary";
const otherEnvironmentKey = "tr_prod_sk_patchbay-other-environment-canary";
const searchItems = z.array(
  z.object({
    connectionId: z.string(),
    toolId: z.string(),
    toolName: z.string(),
    definitionFingerprint: z.string(),
  }),
);

test("Trigger.dev catalog tools preserve API requests and enforce live group permissions", async ({
  installation,
  page,
}) => {
  test.setTimeout(90_000);
  const app = await consumerInstallation(installation);
  const requests: {
    method: string;
    url: string;
    authorization: string | undefined;
    body: string;
  }[] = [];
  const upstream = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) {
      body += chunk;
    }
    requests.push({
      method: request.method ?? "",
      url: request.url ?? "",
      authorization: request.headers.authorization,
      body,
    });
    const url = new URL(request.url ?? "/", "http://fixture.invalid");
    const permitted = [
      "GET /api/v1/runs",
      "GET /api/v3/runs/run_fixture",
      "GET /api/v1/runs/run_fixture/trace",
      "POST /api/v1/tasks/fixture-task/trigger",
      "POST /api/v2/runs/run_fixture/cancel",
      "POST /api/v1/runs/run_fixture/replay",
    ].includes(`${request.method} ${url.pathname}`);
    if (
      !permitted ||
      ![environmentKey, otherEnvironmentKey].some(
        (key) => request.headers.authorization === `Bearer ${key}`,
      )
    ) {
      response
        .writeHead(401, { "Content-Type": "application/json" })
        .end(JSON.stringify({ error: "fixture-upstream-error-canary" }));
      return;
    }
    response.writeHead(200, { "Content-Type": "application/json" }).end(
      JSON.stringify(
        url.pathname.endsWith("/trace")
          ? {
              trace: {
                rootSpan: {
                  id: "span_fixture",
                  children: [{ message: "fixture log" }],
                },
              },
            }
          : url.pathname === "/api/v1/runs"
            ? {
                data: [{ id: "run_fixture", status: "COMPLETED" }],
                pagination: { next: "run_next" },
              }
            : {
                id: "run_fixture",
                status: "COMPLETED",
                output: { preserved: true },
              },
      ),
    );
  });
  upstream.listen(0, "127.0.0.1");
  await once(upstream, "listening");
  const address = upstream.address();
  if (!address || typeof address === "string") {
    throw new Error("Missing Trigger.dev fixture listener");
  }
  const endpoint = `http://127.0.0.1:${address.port}`;
  const client = await controlledClient(installation.url);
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
  try {
    const catalog = await request("catalog");
    const released = catalog.body.providers.find(
      (entry: { origin: string; providerId: string }) => {
        return entry.origin === "bundled" && entry.providerId === "trigger";
      },
    );
    expect(released?.status).toBe("compatible");
    const selection = {
      origin: "bundled",
      providerId: "trigger",
      revision: released.revision,
      digest: released.digest,
    };
    const forked = await request("catalog/local/fork", selection);
    expect(forked.status).toBe(200);
    const definition = providerDefinitionSchema.parse(
      JSON.parse(forked.body.definitionJson),
    );
    const setup = definition.setups[0];
    if (!setup || !("document" in setup.target)) {
      throw new Error("Missing Trigger.dev OpenAPI setup");
    }
    // Keep every released operation and schema; only the fixture destination changes.
    setup.target.baseUrl = endpoint;
    setup.target.document.servers = [{ url: endpoint }];
    const imported = await request(
      `catalog/local/import?providerId=${forked.body.providerId}&revision=1`,
      definition,
    );
    expect(imported.status, JSON.stringify(imported.body)).toBe(200);
    const input = {
      origin: "local",
      providerId: imported.body.providerId,
      revision: imported.body.revision,
      digest: imported.body.digest,
      setupId: "environment-rest",
      name: "Trigger.dev Development",
      network: "internal",
      allowPlaintextCredentials: true,
      acknowledgeStale: false,
      account: "Fixture project",
      resource: "Development environment",
      secret: environmentKey,
    };
    const preview = await request("catalog/create/preview", input);
    expect(preview.status).toBe(200);
    const created = await request("catalog/create", {
      ...input,
      confirmation: preview.body.confirmation,
    });
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    const connection = created.body;
    const guide = await request("catalog/guidance", { id: connection.id });
    expect(JSON.stringify(guide.body)).not.toContain(environmentKey);
    expect(JSON.stringify(guide.body)).toContain("environment API key");
    expect(requests).toHaveLength(0);
    const group = await app.group("Trigger.dev consumers");
    async function grant(mode: string) {
      const current = await request(`access-groups/${group.id}`);
      const granted = await request(
        `access-groups/${group.id}/grants/${connection.id}`,
        { revision: current.body.revision, mode },
        "PUT",
      );
      expect(granted.status).toBe(200);
    }
    await grant("all");
    const tokens = await client.enroll(page, group.resource, group.password);
    const rpc = (name: string, args: unknown = {}) => {
      return updateRpc(group.resource, tokens.access_token, name, args);
    };
    const inventory = await rpc("patchbay.search");
    const tools = externalSearchItems(
      searchItems.parse(inventory.result.structuredContent.items),
    );
    expect(tools).toHaveLength(6);
    function tool(method: string, path: string) {
      const found = tools.find(
        (entry) => entry.toolName === JSON.stringify(["openapi", method, path]),
      );
      if (!found) {
        throw new Error(`Missing Trigger.dev ${method} ${path}`);
      }
      return found;
    }
    function call(method: string, path: string, args: unknown) {
      const item = tool(method, path);
      return rpc("patchbay.call", {
        connectionId: item.connectionId,
        toolId: item.toolId,
        definitionFingerprint: item.definitionFingerprint,
        arguments: args,
      });
    }
    const listed = await call("GET", "/api/v1/runs", {
      query: {
        "page[size]": 10,
        "page[after]": "run_cursor +",
        "filter[status]": "FAILED,COMPLETED",
        "filter[createdAt][period]": "1d",
      },
    });
    expect(listed.result.structuredContent).toMatchObject({
      data: [{ id: "run_fixture" }],
      pagination: { next: "run_next" },
    });
    const url = new URL(requests[0]?.url ?? "", endpoint);
    expect(url.searchParams.get("page[after]")).toBe("run_cursor +");
    expect(url.searchParams.get("filter[status]")).toBe("FAILED,COMPLETED");
    expect(requests[0]?.authorization).toBe(`Bearer ${environmentKey}`);
    const triggered = await call(
      "POST",
      "/api/v1/tasks/{taskIdentifier}/trigger",
      {
        path: { taskIdentifier: "fixture-task" },
        body: {
          payload: { message: "hello", nested: [1, null] },
          options: { idempotencyKey: "fixture-retry-key" },
        },
      },
    );
    expect(triggered.result.structuredContent.id).toBe("run_fixture");
    expect(JSON.parse(requests[1]?.body ?? "{}")).toEqual({
      payload: { message: "hello", nested: [1, null] },
      options: { idempotencyKey: "fixture-retry-key" },
    });
    for (const [method, path] of [
      ["GET", "/api/v3/runs/{runId}"],
      ["GET", "/api/v1/runs/{runId}/trace"],
      ["POST", "/api/v2/runs/{runId}/cancel"],
      ["POST", "/api/v1/runs/{runId}/replay"],
    ] as const) {
      const result = await call(method, path, {
        path: { runId: "run_fixture" },
      });
      if (path.endsWith("/trace")) {
        expect(result.result.structuredContent.trace.rootSpan.children).toEqual(
          [{ message: "fixture log" }],
        );
      } else {
        expect(result.result.structuredContent.id).toBe("run_fixture");
      }
    }
    expect(requests).toHaveLength(6);
    const otherInput = {
      ...input,
      name: "Trigger.dev Production",
      secret: otherEnvironmentKey,
    };
    const otherPreview = await request("catalog/create/preview", otherInput);
    expect(otherPreview.status).toBe(200);
    const otherCreated = await request("catalog/create", {
      ...otherInput,
      confirmation: otherPreview.body.confirmation,
    });
    expect(otherCreated.status).toBe(200);
    const currentGroup = await request(`access-groups/${group.id}`);
    const otherGrant = await request(
      `access-groups/${group.id}/grants/${otherCreated.body.id}`,
      { revision: currentGroup.body.revision, mode: "all" },
      "PUT",
    );
    expect(otherGrant.status).toBe(200);
    const otherInventory = await rpc("patchbay.search");
    const otherTool = searchItems
      .parse(otherInventory.result.structuredContent.items)
      .find(
        (entry) =>
          entry.connectionId === otherCreated.body.id &&
          entry.toolName ===
            JSON.stringify(["openapi", "GET", "/api/v3/runs/{runId}"]),
      );
    if (!otherTool) {
      throw new Error("Missing other environment's run tool");
    }
    const otherResult = await rpc("patchbay.call", {
      connectionId: otherTool.connectionId,
      toolId: otherTool.toolId,
      definitionFingerprint: otherTool.definitionFingerprint,
      arguments: { path: { runId: "run_fixture" } },
    });
    expect(otherResult.result.structuredContent.id).toBe("run_fixture");
    expect(requests[6]?.authorization).toBe(`Bearer ${otherEnvironmentKey}`);
    const invalid = await call(
      "POST",
      "/api/v1/tasks/{taskIdentifier}/trigger",
      { path: { taskIdentifier: "fixture-task" }, body: {} },
    );
    expect(invalid.error?.data.code).toBe("INPUT_INVALID");
    expect(requests).toHaveLength(7);
    await grant("selected");
    const denied = await call(
      "POST",
      "/api/v1/tasks/{taskIdentifier}/trigger",
      { path: { taskIdentifier: "fixture-task" }, body: { payload: {} } },
    );
    expect(denied.error?.data.code).toBe("TOOL_UNAVAILABLE");
    expect(requests).toHaveLength(7);
  } finally {
    await client.close();
    await app.server.stop();
    upstream.closeAllConnections();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
  }
});
