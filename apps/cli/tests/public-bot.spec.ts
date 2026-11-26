import { once } from "node:events";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { request } from "node:http";
import { createServer } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  botInstallation,
  connectBot,
  createBot,
  createSharedWorkspace,
  issueBotToken,
  issueHumanToken,
  setBotGrant,
} from "./bot-installation.js";
import { friend } from "./github-fixture.js";
import { httpRequest, rawHttpRequest, readHttpResponse } from "./http.js";
import {
  createInstallation,
  expect,
  test as installationTest,
} from "./installation.js";
import { workspaceConnectionSettings } from "./personal-mcp-fixture.js";
import { createTlsProxy } from "./tls-proxy.js";

type Proxy = Awaited<ReturnType<typeof createTlsProxy>>;
type BotInstallation = Awaited<ReturnType<typeof botInstallation>>;
type ObservedTool = Awaited<ReturnType<BotInstallation["probe"]>>[number];
const absentBot = "11111111-1111-4111-8111-111111111111";
const pilotOrigin = "https://pilot.example";

const test = installationTest.extend<{
  publicEndpoint: { port: number; proxy: Proxy };
}>({
  publicEndpoint: async ({ installation }, use) => {
    const endpoint = await createInstallation();
    try {
      const proxy = await createTlsProxy(
        installation.directory,
        endpoint.url,
        "pilot.example",
        { publicBot: true },
      );
      try {
        await use({ port: endpoint.port, proxy });
      } finally {
        await proxy.close();
      }
    } finally {
      await endpoint.dispose();
    }
  },
});

function publicFlags(origin: string, port: number, botId: string) {
  return [
    "--public-origin",
    origin,
    "--public-port",
    String(port),
    "--public-bot",
    botId,
  ];
}

function botIdFromUrl(url: string) {
  const id = new URL(url).pathname.split("/").at(-1);
  expect(id).toMatch(/^[a-f\d-]{36}$/);
  return id ?? "";
}

function rpc(
  proxy: Proxy,
  token: string,
  method: string,
  params?: Record<string, unknown>,
) {
  return proxy.request("/mcp", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
}

function toolCall({ name: _name, ...target }: ObservedTool, query: string) {
  return {
    name: "patchbay.call",
    arguments: { ...target, arguments: { query } },
  };
}

async function readRpc(response: Response): Promise<unknown> {
  if (response.headers.get("content-type")?.includes("text/event-stream")) {
    const stream = await response.text();
    const payload = stream.match(/^data: (.+)$/m)?.[1];
    if (!payload) {
      throw new Error("Expected an MCP response frame.");
    }
    return JSON.parse(payload);
  }
  return response.json();
}

test("one configured Bot discovers and calls its granted tool over public HTTPS", async ({
  installation,
  page,
  publicEndpoint: { port, proxy },
}) => {
  test.setTimeout(60_000);
  const app = await botInstallation(installation);
  try {
    const workspace = await app.claim(page);
    const connectionId = await app.connect(page, workspace, "Pilot upstream");
    const [observed] = await app.probe(page, workspace, connectionId);
    if (!observed) {
      throw new Error("The fixture Connection must expose a tool.");
    }
    await createBot(page, "Pilot Bot");
    const botId = botIdFromUrl(page.url());
    const token = await issueBotToken(page, "Pilot connector", "Never");
    await page.goto(
      `${installation.url}${workspace}/connections/${connectionId}/access`,
    );
    await setBotGrant(page, "Pilot Bot", "All tools");

    const disabled = await proxy.request("/mcp");
    expect(disabled.status).toBe(502);
    await app.restart(publicFlags(proxy.origin, port, botId));
    const discovery = await rpc(proxy, token, "initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "Pilot HTTPS fixture", version: "1" },
    });
    expect(discovery.status).toBe(200);
    const discoveryResult = await readRpc(discovery);
    expect(discoveryResult).toMatchObject({
      result: { serverInfo: { name: "Patchbay" } },
    });
    const listed = await rpc(proxy, token, "tools/list");
    expect(listed.status).toBe(200);
    const listedResult = await readRpc(listed);
    expect(listedResult).toMatchObject({
      result: {
        tools: expect.arrayContaining([
          expect.objectContaining({ name: "patchbay.call" }),
        ]),
      },
    });
    const search = await rpc(proxy, token, "tools/call", {
      name: "patchbay.search",
      arguments: {},
    });
    const searchResult = await readRpc(search);
    expect(searchResult).toMatchObject({
      result: {
        structuredContent: {
          items: [{ connectionId, toolName: observed.name }],
        },
      },
    });
    const { name: _name, ...target } = observed;
    app.upstream.calls.length = 0;
    const call = await rpc(proxy, token, "tools/call", {
      name: "patchbay.call",
      arguments: { ...target, arguments: { query: "pilot dispatch" } },
    });
    const callResult = await readRpc(call);
    expect(callResult).toMatchObject({
      result: { content: [expect.objectContaining({ type: "text" })] },
    });
    expect(
      app.upstream.calls.filter(({ method }) => method === "tools/call"),
    ).toEqual([
      expect.objectContaining({
        toolName: observed.name,
        authorization: "Bearer Pilot upstream",
        arguments: { query: "pilot dispatch" },
      }),
    ]);
  } finally {
    await app.close();
  }
});

test("configured public Bot observes Shared Connection pause and authorized repair", async ({
  browser,
  installation,
  page,
  publicEndpoint: { port, proxy },
}) => {
  test.setTimeout(60_000);
  const app = await botInstallation(installation);
  const memberContext = await browser.newContext();
  try {
    await app.claim(page);
    const workspace = await createSharedWorkspace(page, "Pilot Studio");
    const member = await memberContext.newPage();
    await app.invite(page, member, workspace, friend, "Workspace Admin");
    const name = "Member provider";
    const connectionId = await app.connect(member, workspace, name);
    const [observed] = await app.probe(member, workspace, connectionId);
    if (!observed) {
      throw new Error("Expected a provider tool.");
    }

    await member.goto(installation.url + workspace);
    await createBot(member, "Pilot Studio Bot");
    const botId = botIdFromUrl(member.url());
    const token = await issueBotToken(member, "Pilot connector", "Never");
    await member.goto(
      `${installation.url}${workspace}/connections/${connectionId}/access`,
    );
    await setBotGrant(member, "Pilot Studio Bot", "All tools");
    await app.restart(publicFlags(proxy.origin, port, botId));

    async function search() {
      const result = await rpc(proxy, token, "tools/call", {
        name: "patchbay.search",
        arguments: {},
      });
      return readRpc(result);
    }
    async function call(tool: ObservedTool) {
      const result = await rpc(
        proxy,
        token,
        "tools/call",
        toolCall(tool, "public offboarding"),
      );
      return readRpc(result);
    }
    expect(await search()).toMatchObject({
      result: { structuredContent: { items: [{ connectionId }] } },
    });
    expect(await call(observed)).toMatchObject({
      result: { content: [{ type: "text" }] },
    });

    const root = `${installation.url}/api${workspace}`;
    const headers = { Origin: installation.url, "X-Patchbay-Request": "1" };
    const roster = await page.request.get(`${root}/members`);
    const { members } = await roster.json();
    const departing = members.find(
      (entry: { name: string }) => entry.name === friend.login,
    );
    const removal = await page.request.delete(
      `${root}/members/${departing.id}`,
      { headers, data: {} },
    );
    expect(removal.status(), await removal.text()).toBe(200);
    app.upstream.calls.length = 0;
    expect(await search()).toMatchObject({
      result: { structuredContent: { items: [] } },
    });
    expect(await call(observed)).toMatchObject({
      error: { data: { code: "TOOL_UNAVAILABLE" } },
    });
    expect(app.upstream.calls).toEqual([]);

    const target = `${root}/connections/${connectionId}`;
    const details = await page.request.get(target);
    const saved = await details.json();
    expect(saved).toMatchObject({ id: connectionId, paused: true });
    const repair = await page.request.patch(target, {
      headers,
      data: {
        ...workspaceConnectionSettings(name, "public-replacement-token"),
        revision: saved.revision,
      },
    });
    expect(repair.status(), await repair.text()).toBe(200);
    const [current] = await app.probe(page, workspace, connectionId);
    if (!current) {
      throw new Error("Expected the repaired provider tool.");
    }
    expect(current.toolId).toBe(observed.toolId);
    expect(await search()).toMatchObject({
      result: { structuredContent: { items: [{ connectionId }] } },
    });
    expect(await call(current)).toMatchObject({
      result: { content: [{ type: "text" }] },
    });
    expect(
      app.upstream.calls.filter(({ method }) => method === "tools/call"),
    ).toEqual([
      expect.objectContaining({
        authorization: "Bearer public-replacement-token",
      }),
    ]);
  } finally {
    await memberContext.close();
    await app.close();
  }
});

test("the Bot listener accepts only the exact public Host and raw MCP target", async ({
  installation,
  page,
  publicEndpoint: { port, proxy },
}) => {
  test.setTimeout(60_000);
  const app = await botInstallation(installation);
  try {
    const workspace = await app.claim(page);
    await createBot(page, "Public only");
    const token = await issueBotToken(page, "Pilot", "Never");
    await app.restart(
      publicFlags(proxy.origin, port, botIdFromUrl(page.url())),
    );
    const authorization = { Authorization: `Bearer ${token}` };
    const publicHost = new URL(proxy.origin).host;
    const privateHost = new URL(installation.url).host;
    for (const path of [
      "/",
      workspace,
      "/setup",
      "/sign-in",
      "/health/ready",
      "/api/installation/status",
      "/api/management/v1/connections",
      "/api/auth/get-session",
      "/api/auth/callback/github",
      "/oauth/authorize",
      "/oauth/register",
      "/oauth/token",
      "/.well-known/oauth-authorization-server",
      "/.well-known/oauth-protected-resource/mcp",
      "/assets/consumer.js",
      "/assets/consumer.css",
      "/_serverFn/fixture",
      "/MCP",
      "/mcp/",
      "/%6dcp",
      "/mcp%2f",
      "/mcp%3f",
      "/mcp?",
      "/mcp?value=1",
      "/mcp#part",
      "/probe/../mcp",
      "/probe/%2e%2e/mcp",
      "//mcp",
      "/\\mcp",
      `${proxy.origin}/mcp`,
    ]) {
      const denied = await proxy.request(path, { headers: authorization });
      expect(denied.status, path).toBe(404);
    }
    for (const headers of [
      { Host: privateHost },
      { Host: `pilot.example.:${new URL(proxy.origin).port}` },
      { Host: publicHost.toUpperCase() },
      { Host: `${publicHost}, ${privateHost}` },
      { Forwarded: `host=${privateHost};proto=https` },
      { Via: "1.1 proxy.example" },
      { "X-Forwarded-Host": publicHost },
      { "X-Forwarded-Proto": "https" },
      { "X-Forwarded-For": "192.0.2.24" },
      { "X-Forwarded-Prefix": "/mcp" },
      { "X-Original-URL": "/mcp" },
      { "X-Rewrite-URL": "/mcp" },
      { "X-Real-IP": "192.0.2.24" },
    ]) {
      const denied = await proxy.request("/mcp", {
        headers: { ...authorization, ...headers },
      });
      expect(denied.status, String(Object.keys(headers))).toBe(403);
    }
    for (const headers of [
      [],
      [`Host: ${publicHost}`, `hOSt: ${publicHost}`],
      [
        `Host: ${publicHost}`,
        `Authorization: Bearer ${token}`,
        "authorization: Bearer secondary",
      ],
    ]) {
      const response = await rawHttpRequest(port, "/mcp", headers);
      expect(response.split("\r\n")[0]).toMatch(/ (400|403) /);
    }
    const challenge = await proxy.request("/mcp");
    expect(challenge.status).toBe(401);
    expect(challenge.headers.get("www-authenticate")).toMatch(/^Bearer\b/);
    expect(challenge.headers.get("www-authenticate")).not.toContain(
      "resource_metadata",
    );
    const wrongPrivateHost = await httpRequest(app.resource, {
      headers: { Host: publicHost, ...authorization },
    });
    expect(wrongPrivateHost.status).toBe(403);
    const privateReady = await fetch(`${installation.url}/health/ready`);
    expect(privateReady.status).toBe(200);
    expect(app.upstream.calls).toEqual([]);
  } finally {
    await app.close();
  }
});

test("public MCP checks current Bot credentials and grants while private clients continue", async ({
  installation,
  page,
  publicEndpoint: { port, proxy },
}) => {
  test.setTimeout(90_000);
  await installation.freezeClock(Date.now());
  const app = await botInstallation(installation);
  const privateClients: Awaited<ReturnType<typeof connectBot>>[] = [];
  try {
    const personal = await app.claim(page);
    const personalConnection = await app.connect(
      page,
      personal,
      "Private upstream",
    );
    const [privateTool] = await app.probe(page, personal, personalConnection);
    const humanToken = await issueHumanToken(page, app.resource);
    await page.goto(installation.url + personal);

    const shared = await createSharedWorkspace(page, "Pilot Workspace");
    const connectionId = await app.connect(page, shared, "Shared upstream");
    const [sharedTool] = await app.probe(page, shared, connectionId);
    if (!privateTool || !sharedTool) {
      throw new Error("Both fixture Connections must expose a tool.");
    }
    await createBot(page, "Other Bot");
    const otherToken = await issueBotToken(page, "Other connector", "Never");
    await createBot(page, "Public Bot");
    const botUrl = page.url();
    const botId = botIdFromUrl(botUrl);
    const lasting = await issueBotToken(page, "Public connector", "Never");
    await page.getByRole("button", { name: "Hide token" }).click();
    const expiring = await issueBotToken(page, "Temporary connector", "7 days");
    await page.getByRole("button", { name: "Hide token" }).click();
    const revocable = await issueBotToken(page, "Revocable connector", "Never");
    const accessUrl = `${installation.url}${shared}/connections/${connectionId}/access`;
    await page.goto(accessUrl);
    await setBotGrant(page, "Public Bot", "All tools");
    await setBotGrant(page, "Other Bot", "All tools");
    await app.restart(publicFlags(proxy.origin, port, botId));

    const privateCalls = [
      { token: otherToken, params: toolCall(sharedTool, "private Bot") },
      { token: humanToken, params: toolCall(privateTool, "private human") },
    ];
    app.upstream.calls.length = 0;
    for (const { token, params } of privateCalls) {
      const denied = await rpc(proxy, token, "tools/call", params);
      expect(denied.status).toBe(401);
      const body = await denied.text();
      expect(body.includes(token)).toBe(false);
    }
    expect(app.upstream.calls).toEqual([]);

    for (const { token, params } of privateCalls) {
      const privateClient = await connectBot(app.resource, token);
      privateClients.push(privateClient);
      const called = await privateClient.callTool(params);
      expect(called.content).toEqual([
        { type: "text", text: "Selected account result" },
      ]);
    }
    const privateDispatches = app.upstream.calls.filter(({ method }) => {
      return method === "tools/call";
    });
    expect(privateDispatches).toMatchObject([
      {
        authorization: "Bearer Shared upstream",
        arguments: { query: "private Bot" },
      },
      {
        authorization: "Bearer Private upstream",
        arguments: { query: "private human" },
      },
    ]);
    const publicBotOnPrivate = await connectBot(app.resource, lasting);
    privateClients.push(publicBotOnPrivate);
    const privateList = await publicBotOnPrivate.listTools();
    expect(privateList.tools.length).toBeGreaterThan(0);
    for (const token of [lasting, expiring, revocable]) {
      const listed = await rpc(proxy, token, "tools/list");
      expect(listed.status).toBe(200);
    }
    async function search() {
      const result = await rpc(proxy, lasting, "tools/call", {
        name: "patchbay.search",
        arguments: {},
      });
      return readRpc(result);
    }
    async function call(tool: ObservedTool) {
      const result = await rpc(
        proxy,
        lasting,
        "tools/call",
        toolCall(tool, "public scope"),
      );
      return readRpc(result);
    }
    const sharedSearch = await search();
    expect(sharedSearch).toMatchObject({
      result: {
        structuredContent: { items: [{ connectionId, toolName: "search" }] },
      },
    });
    app.upstream.calls.length = 0;
    const deniedPrivateTool = await call(privateTool);
    expect(deniedPrivateTool).toMatchObject({
      error: { data: { code: "TOOL_UNAVAILABLE" } },
    });
    expect(app.upstream.calls).toEqual([]);

    await page.goto(accessUrl);
    const row = page
      .getByRole("table", { name: "Bot Connection Grants" })
      .getByRole("row", { name: /Public Bot/ });
    await row.getByRole("button", { name: "Edit grant" }).click();
    await page.getByRole("button", { name: "Remove grant" }).click();
    await expect(row.getByText("No grant", { exact: true })).toBeVisible();
    const emptySearch = await search();
    expect(emptySearch).toMatchObject({
      result: { structuredContent: { items: [] } },
    });
    const deniedSharedTool = await call(sharedTool);
    expect(deniedSharedTool).toMatchObject({
      error: { data: { code: "TOOL_UNAVAILABLE" } },
    });
    expect(app.upstream.calls).toEqual([]);
    await setBotGrant(page, "Public Bot", "All tools");
    const grantedSharedTool = await call(sharedTool);
    expect(grantedSharedTool).toMatchObject({
      result: { content: [{ type: "text", text: "Selected account result" }] },
    });
    expect(
      app.upstream.calls.filter(({ method }) => method === "tools/call"),
    ).toEqual([
      expect.objectContaining({ authorization: "Bearer Shared upstream" }),
    ]);

    await page.goto(botUrl);
    const tokenRow = page
      .getByRole("listitem")
      .filter({ hasText: "Revocable connector" });
    await tokenRow.getByRole("button", { name: "Revoke token" }).click();
    await page.getByRole("button", { name: "Confirm revocation" }).click();
    await expect(tokenRow).toContainText("Revoked");
    const revoked = await rpc(proxy, revocable, "tools/list");
    expect(revoked.status).toBe(401);
    await installation.advanceClock(7 * 86_400_000);
    const expired = await rpc(proxy, expiring, "tools/list");
    expect(expired.status).toBe(401);
    const active = await rpc(proxy, lasting, "tools/list");
    expect(active.status).toBe(200);
  } finally {
    await Promise.all(privateClients.map((client) => client.close()));
    await app.close();
  }
});

test("public Bot rejects late authority and forwarding fields within its byte budget", async ({
  installation,
  page,
  publicEndpoint: { port, proxy },
}) => {
  test.setTimeout(60_000);
  const app = await botInstallation(installation);
  try {
    const workspace = await app.claim(page);
    const connectionId = await app.connect(page, workspace, "Header fixture");
    const [tool] = await app.probe(page, workspace, connectionId);
    if (!tool) {
      throw new Error("The fixture Connection must expose a tool.");
    }
    await createBot(page, "Header Bot");
    const botId = botIdFromUrl(page.url());
    const token = await issueBotToken(page, "Header connector", "Never");
    await page.goto(
      `${installation.url}${workspace}/connections/${connectionId}/access`,
    );
    await setBotGrant(page, "Header Bot", "All tools");
    await app.restart(publicFlags(proxy.origin, port, botId));

    const body = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: toolCall(tool, "header fixture"),
    });
    const host = new URL(proxy.origin).host;
    const headers = [
      ["Host", host],
      ["Authorization", `Bearer ${token}`],
      ["Content-Type", "application/json"],
      ["Accept", "application/json, text/event-stream"],
      ["Content-Length", String(Buffer.byteLength(body))],
      ...Array.from({ length: 1050 }, () => ["X", "a"]),
    ];
    const options = { method: "POST", body };
    const throughSocket = (fields: string[][]) => {
      return new Promise<Response>((resolve, reject) => {
        const outgoing = request(
          `http://127.0.0.1:${port}/mcp`,
          { method: options.method, headers: fields.flat() },
          (incoming) => {
            readHttpResponse(incoming).then(resolve, reject);
          },
        );
        outgoing.on("error", reject);
        outgoing.end(body);
      });
    };
    const throughTls = (fields: string[][]) => {
      return proxy.request("/mcp", {
        ...options,
        headers: fields.flat(),
      });
    };

    app.upstream.calls.length = 0;
    for (const send of [throughSocket, throughTls]) {
      const accepted = await send(headers);
      expect(accepted.status, send.name).toBe(200);
    }
    const dispatched = app.upstream.calls.filter(
      ({ method }) => method === "tools/call",
    );
    expect(dispatched).toHaveLength(2);
    app.upstream.calls.length = 0;

    for (const send of [throughSocket, throughTls]) {
      for (const field of [
        ["Host", host],
        ["Authorization", "Bearer duplicate"],
        ["Forwarded", "proto=https"],
      ]) {
        const early = await send([
          ...headers.slice(0, 5),
          field,
          ...headers.slice(5),
        ]);
        expect(early.status, `${send.name} early ${field[0]}`).toBe(403);
        const late = await send([...headers, field]);
        expect(late.status, `${send.name} late ${field[0]}`).toBe(403);
      }
      const oversized = await send([
        ...headers,
        ["X-Large", "a".repeat(16_384)],
      ]);
      expect(oversized.status, send.name).toBe(431);
    }
    expect(app.upstream.calls).toEqual([]);
  } finally {
    await app.close();
  }
});

test("public Bot admits no work while the primary bind is pending and fails", async ({
  installation,
  page,
  publicEndpoint: { port, proxy },
}) => {
  test.setTimeout(60_000);
  const app = await botInstallation(installation);
  try {
    const workspace = await app.claim(page);
    const connectionId = await app.connect(page, workspace, "Startup fixture");
    const [tool] = await app.probe(page, workspace, connectionId);
    if (!tool) {
      throw new Error("The fixture Connection must expose a tool.");
    }
    await createBot(page, "Startup Bot");
    const botId = botIdFromUrl(page.url());
    const token = await issueBotToken(page, "Startup connector", "Never");
    await page.goto(
      `${installation.url}${workspace}/connections/${connectionId}/access`,
    );
    await setBotGrant(page, "Startup Bot", "All tools");
    await app.stop();

    const occupied = createServer();
    occupied.listen(installation.port, "127.0.0.1");
    await once(occupied, "listening");
    const flags = publicFlags(proxy.origin, port, botId);
    const preload = fileURLToPath(
      new URL("./fixtures/private-bind-gate.mjs", import.meta.url),
    );
    const blocked = app.launch(flags, preload);
    const held = join(installation.directory, "private-bind-held");
    const release = join(installation.directory, "private-bind-release");
    try {
      await expect.poll(() => existsSync(held), { timeout: 15_000 }).toBe(true);
      app.upstream.calls.length = 0;
      const pending = await rpc(
        proxy,
        token,
        "tools/call",
        toolCall(tool, "before readiness"),
      );
      expect(pending.status).toBe(503);
      expect(app.upstream.calls).toEqual([]);
    } finally {
      await writeFile(release, "");
      try {
        const failure = await blocked.result();
        expect(failure.code).toBe(1);
        expect(failure.stderr).toContain("LISTEN_FAILED");
      } finally {
        await new Promise<void>((resolve) => {
          occupied.close(() => resolve());
        });
      }
    }

    const closed = await proxy.request("/mcp");
    expect(closed.status).toBe(502);
    await app.restart(flags);
    const admitted = await rpc(
      proxy,
      token,
      "tools/call",
      toolCall(tool, "after readiness"),
    );
    expect(admitted.status).toBe(200);
    const dispatched = app.upstream.calls.filter(
      ({ method }) => method === "tools/call",
    );
    expect(dispatched).toMatchObject([
      { arguments: { query: "after readiness" } },
    ]);
  } finally {
    await app.close();
  }
});

test("invalid public Bot settings and either occupied port leave the installation stopped", async ({
  installation,
  page,
}) => {
  test.setTimeout(120_000);
  const app = await botInstallation(installation);
  const endpoint = await createInstallation();
  function reserve(port: number) {
    const socket = createServer();
    socket.listen(port, "127.0.0.1");
    return socket;
  }
  try {
    await app.claim(page);
    await createBot(page, "Bound Bot");
    const botId = botIdFromUrl(page.url());
    await app.stop();
    const valid = publicFlags(pilotOrigin, endpoint.port, botId);
    for (const flags of [
      valid.slice(0, 2),
      valid.slice(2),
      publicFlags("http://pilot.example", endpoint.port, botId),
      publicFlags("https://bad:secret@pilot.example", endpoint.port, botId),
      publicFlags(`${pilotOrigin}/mcp`, endpoint.port, botId),
      publicFlags(`${pilotOrigin}/../`, endpoint.port, botId),
      publicFlags(`${pilotOrigin}?query=1`, endpoint.port, botId),
      publicFlags(`${pilotOrigin}#fragment`, endpoint.port, botId),
      publicFlags("https://*.example", endpoint.port, botId),
      publicFlags("https://pilot.example:0", endpoint.port, botId),
      publicFlags(
        installation.url.replace("http:", "https:"),
        endpoint.port,
        botId,
      ),
      publicFlags(pilotOrigin, endpoint.port, "invalid-bot-id"),
      publicFlags(pilotOrigin, endpoint.port, absentBot),
      publicFlags(pilotOrigin, 0, botId),
      publicFlags(pilotOrigin, 65536, botId),
      publicFlags(pilotOrigin, installation.port, botId),
      [...valid, "--public-access-group", absentBot],
      [...valid.slice(0, 4), "--public-access-group", absentBot],
      [...valid, "--public-origin", "https://duplicate.example"],
    ]) {
      const refused = await app.launch(flags).result();
      expect(refused.code, flags.join(" ")).toBe(1);
      expect(refused.stderr).toContain("CONFIG_INVALID");
    }
    await expect(fetch(`${installation.url}/health/ready`)).rejects.toThrow();
    await expect(fetch(`${endpoint.url}/mcp`)).rejects.toThrow();
    for (const port of [endpoint.port, installation.port]) {
      const occupied = reserve(port);
      await once(occupied, "listening");
      try {
        const failed = await app.launch(valid).result();
        expect(failed.code).toBe(1);
        expect(failed.stderr).toContain("LISTEN_FAILED");
        const free = reserve(
          port === endpoint.port ? installation.port : endpoint.port,
        );
        try {
          await once(free, "listening");
        } finally {
          await new Promise<void>((resolve) => free.close(() => resolve()));
        }
      } finally {
        await new Promise<void>((resolve) => occupied.close(() => resolve()));
      }
    }
    await app.restart(valid);
    const challenge = await httpRequest(`${endpoint.url}/mcp`, {
      headers: { Host: new URL(pilotOrigin).host },
    });
    expect(challenge.status).toBe(401);
  } finally {
    await endpoint.dispose();
    await app.close();
  }
});

test("an Owner installation refuses the collaborative Bot selector", async ({
  installation,
}) => {
  const result = await installation
    .serve(
      publicFlags(
        pilotOrigin,
        installation.port === 7332 ? 7333 : 7332,
        absentBot,
      ),
    )
    .result();
  expect(result.code).toBe(1);
  expect(result.stderr).toContain("CONFIG_INVALID");
  await expect(fetch(`${installation.url}/health/ready`)).rejects.toThrow();
});
