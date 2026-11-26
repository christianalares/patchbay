import { once } from "node:events";
import { createServer } from "node:http";
import { providerDefinitionSchema } from "@patchbay/contracts";
import { z } from "zod";
import { controlledClient } from "./consumer-client.js";
import { consumerInstallation } from "./consumer-installation.js";
import { expect, test } from "./installation.js";
import { updateRpc } from "./provider-updates.js";
import { externalSearchItems } from "./search-inventory.js";

const accessToken = "vercel-team-token-fixture-canary";
const otherAccessToken = "vercel-other-team-token-fixture-canary";
const searchItems = z.array(
  z.object({
    connectionId: z.string(),
    toolId: z.string(),
    toolName: z.string(),
    definitionFingerprint: z.string(),
  }),
);

test("Vercel catalog tools preserve team requests and enforce live group permissions", async ({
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
  let projectResponse: unknown = {
    projects: [{ id: "prj_fixture" }],
    pagination: { next: 123 },
  };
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
      "GET /v10/projects",
      "GET /v7/deployments",
      "GET /v13/deployments/dpl_fixture",
      "GET /v3/deployments/dpl_fixture/events",
      "PATCH /v12/deployments/dpl_fixture/cancel",
      "POST /v13/deployments",
    ].includes(`${request.method} ${url.pathname}`);
    if (
      !permitted ||
      ![accessToken, otherAccessToken].some(
        (token) => request.headers.authorization === `Bearer ${token}`,
      )
    ) {
      response
        .writeHead(401, { "Content-Type": "application/json" })
        .end(JSON.stringify({ error: "fixture-vercel-error-canary" }));
      return;
    }
    const result = url.pathname.endsWith("/events")
      ? [{ type: "stdout", text: "fixture build log", created: 123 }]
      : url.pathname === "/v10/projects"
        ? projectResponse
        : url.pathname === "/v7/deployments"
          ? { deployments: [{ uid: "dpl_fixture" }], pagination: { next: 456 } }
          : {
              id: "dpl_fixture",
              readyState: "READY",
              extra: { retained: true },
            };
    response
      .writeHead(200, { "Content-Type": "application/json" })
      .end(JSON.stringify(result));
  });
  upstream.listen(0, "127.0.0.1");
  await once(upstream, "listening");
  const address = upstream.address();
  if (!address || typeof address === "string") {
    throw new Error("Missing Vercel fixture listener");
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
        return entry.origin === "bundled" && entry.providerId === "vercel";
      },
    );
    expect(released?.status).toBe("compatible");
    const selection = {
      origin: "bundled",
      providerId: "vercel",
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
      throw new Error("Missing Vercel OpenAPI setup");
    }
    // Exercise the released routes and schemas; change only the destination.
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
      setupId: "token-rest",
      name: "Vercel Work",
      network: "internal",
      allowPlaintextCredentials: true,
      acknowledgeStale: false,
      account: "Fixture Vercel team",
      resource: "Fixture projects",
      secret: accessToken,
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
    expect(JSON.stringify(guide.body)).toContain(
      "https://vercel.com/account/settings/tokens",
    );
    expect(JSON.stringify(guide.body)).not.toContain(accessToken);
    expect(requests).toHaveLength(0);
    const group = await app.group("Vercel consumers");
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
    function call(method: string, path: string, args: unknown) {
      const tool = tools.find(
        (entry) => entry.toolName === JSON.stringify(["openapi", method, path]),
      );
      if (!tool) {
        throw new Error(`Missing Vercel ${method} ${path}`);
      }
      return rpc("patchbay.call", {
        connectionId: tool.connectionId,
        toolId: tool.toolId,
        definitionFingerprint: tool.definitionFingerprint,
        arguments: args,
      });
    }
    const projects = await call("GET", "/v10/projects", {
      query: { teamId: "team_fixture", search: "website + docs", limit: 10 },
    });
    expect(projects.result.structuredContent).toMatchObject({
      projects: [{ id: "prj_fixture" }],
      pagination: { next: 123 },
    });
    const projectUrl = new URL(requests[0]?.url ?? "", endpoint);
    expect(projectUrl.searchParams.get("search")).toBe("website + docs");
    expect(projectUrl.searchParams.get("teamId")).toBe("team_fixture");
    expect(requests[0]?.authorization).toBe(`Bearer ${accessToken}`);
    const deployments = await call("GET", "/v7/deployments", {
      query: {
        teamId: "team_fixture",
        projectId: "prj_fixture",
        until: 456,
        limit: 10,
      },
    });
    expect(deployments.result.structuredContent).toMatchObject({
      deployments: [{ uid: "dpl_fixture" }],
      pagination: { next: 456 },
    });
    const details = await call("GET", "/v13/deployments/{idOrUrl}", {
      path: { idOrUrl: "dpl_fixture" },
      query: { teamId: "team_fixture" },
    });
    expect(details.result.structuredContent.extra).toEqual({ retained: true });
    const logs = await call("GET", "/v3/deployments/{idOrUrl}/events", {
      path: { idOrUrl: "dpl_fixture" },
      query: {
        teamId: "team_fixture",
        follow: 0,
        delimiter: 0,
        builds: 1,
        limit: 50,
      },
    });
    expect(logs.result.structuredContent.result).toEqual([
      { type: "stdout", text: "fixture build log", created: 123 },
    ]);
    const cancelled = await call("PATCH", "/v12/deployments/{id}/cancel", {
      path: { id: "dpl_fixture" },
      query: { teamId: "team_fixture" },
    });
    expect(cancelled.result.structuredContent.id).toBe("dpl_fixture");
    const redeployed = await call("POST", "/v13/deployments", {
      query: { teamId: "team_fixture" },
      body: {
        name: "fixture-project",
        deploymentId: "dpl_fixture",
        target: "production",
      },
    });
    expect(redeployed.result.structuredContent.id).toBe("dpl_fixture");
    expect(JSON.parse(requests[5]?.body ?? "{}")).toEqual({
      name: "fixture-project",
      deploymentId: "dpl_fixture",
      target: "production",
    });
    expect(requests).toHaveLength(6);
    const otherInput = {
      ...input,
      name: "Vercel Personal",
      secret: otherAccessToken,
    };
    const otherPreview = await request("catalog/create/preview", otherInput);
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
            JSON.stringify(["openapi", "GET", "/v13/deployments/{idOrUrl}"]),
      );
    if (!otherTool) {
      throw new Error("Missing other Connection's deployment tool");
    }
    const otherResult = await rpc("patchbay.call", {
      connectionId: otherTool.connectionId,
      toolId: otherTool.toolId,
      definitionFingerprint: otherTool.definitionFingerprint,
      arguments: { path: { idOrUrl: "dpl_fixture" } },
    });
    expect(otherResult.result.structuredContent.id).toBe("dpl_fixture");
    expect(requests[6]?.authorization).toBe(`Bearer ${otherAccessToken}`);
    projectResponse = [{ id: "prj_flat" }];
    const flatProjects = await call("GET", "/v10/projects", {});
    expect(flatProjects.result.structuredContent.result).toEqual([
      { id: "prj_flat" },
    ]);
    projectResponse = null;
    const emptyProjects = await call("GET", "/v10/projects", {});
    expect(emptyProjects.result.structuredContent.result).toBeNull();
    for (const args of [
      { body: { name: "fixture-project" } },
      {
        body: {
          name: "fixture-project",
          deploymentId: "dpl_fixture",
          env: { SECRET: "override" },
        },
      },
    ]) {
      const invalid = await call("POST", "/v13/deployments", args);
      expect(invalid.error?.data.code).toBe("INPUT_INVALID");
    }
    const streaming = await call("GET", "/v3/deployments/{idOrUrl}/events", {
      path: { idOrUrl: "dpl_fixture" },
      query: { follow: 1, delimiter: 0, builds: 1, limit: 50 },
    });
    expect(streaming.error?.data.code).toBe("INPUT_INVALID");
    expect(requests).toHaveLength(9);
    await grant("selected");
    const denied = await call("PATCH", "/v12/deployments/{id}/cancel", {
      path: { id: "dpl_fixture" },
      query: { teamId: "team_fixture" },
    });
    expect(denied.error?.data.code).toBe("TOOL_UNAVAILABLE");
    expect(requests).toHaveLength(9);
  } finally {
    await client.close();
    await app.server.stop();
    upstream.closeAllConnections();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
  }
});

test("Vercel setup explains token creation and requires a token before review", async ({
  installation,
  page,
}, testInfo) => {
  const app = await consumerInstallation(installation);
  try {
    await page.context().addCookies(
      app.cookie.split("; ").map((pair) => {
        const at = pair.indexOf("=");
        return {
          name: pair.slice(0, at),
          value: pair.slice(at + 1),
          url: installation.url,
        };
      }),
    );
    await page.goto(`${installation.url}/connections/new`);
    await page.getByLabel("Search apps", { exact: true }).fill("Vercel");
    await expect(
      page.getByRole("article", { name: "Vercel availability", exact: true }),
    ).toHaveCount(0);
    const appLink = page.getByRole("link", { name: "Vercel", exact: true });
    await expect(appLink).toContainText("API tools");
    await appLink.click();
    const prerequisite = page.getByRole("complementary", {
      name: "Before connecting",
    });
    await expect(prerequisite).toContainText("Settings → Tokens");
    await expect(prerequisite).toContainText(
      "https://vercel.com/account/settings/tokens",
    );
    await page
      .getByLabel("Connection name", { exact: true })
      .fill("Vercel browser fixture");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(
      page.getByText("Enter an API key or token.", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", {
        name: "Ready to connect Vercel",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      page.getByLabel("Connection name", { exact: true }),
    ).toHaveValue("Vercel browser fixture");
    await page.screenshot({
      path: testInfo.outputPath("vercel-token-setup.png"),
      fullPage: true,
    });
    await page
      .getByLabel("Integration token", { exact: true })
      .fill(accessToken);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(
      page.getByRole("heading", {
        name: "Ready to connect Vercel",
        exact: true,
      }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Add connection", exact: true })
      .click();
    await expect(page).toHaveURL(/\/connections\/[a-f0-9-]{36}$/);
    const listed = await fetch(
      `${installation.url}/api/management/v1/connections`,
      { headers: app.headers },
    );
    expect(listed.status).toBe(200);
    const connections = await listed.json();
    expect(connections).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "Vercel browser fixture" }),
      ]),
    );
    expect(JSON.stringify(connections)).not.toContain(accessToken);
  } finally {
    await app.server.stop();
  }
});
