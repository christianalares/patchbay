import { readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { controlledClient } from "./consumer-client.js";
import { consumerInstallation } from "./consumer-installation.js";
import { expect, test } from "./installation.js";
import { externalSearchItems } from "./search-inventory.js";
import { upstreamFixture } from "./upstream.js";

async function rpc(
  resource: string,
  token: string,
  name: string,
  args: unknown = {},
  paramsExtra: Record<string, unknown> = {},
) {
  const response = await fetch(resource, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${token}`,
      "MCP-Protocol-Version": "2025-06-18",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 10,
      method: name === "tools/list" ? name : "tools/call",
      ...(name === "tools/list"
        ? {}
        : { params: { name, arguments: args, ...paramsExtra } }),
    }),
  });
  expect(response.status).toBe(200);
  const text = await response.text();
  const payload = response.headers
    .get("content-type")
    ?.includes("text/event-stream")
    ? text
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5))
        .join("\n")
    : text;
  return JSON.parse(payload);
}

test("consumer discovers fixed tools and invokes the intended granted Connection", async ({
  installation,
  page,
}) => {
  const upstream = await upstreamFixture();
  const app = await consumerInstallation(installation);
  const client = await controlledClient(installation.url);
  try {
    const created = await fetch(
      `${installation.url}/api/management/v1/connections`,
      {
        method: "POST",
        headers: app.headers,
        body: JSON.stringify({
          name: "Work",
          providerName: "Memories",
          endpoint: upstream.endpoint,
          network: "internal",
          allowPlaintextCredentials: true,
          protocolVersion: "2026-07-28",
          credential: { type: "bearer", secret: "work-tool-secret-canary" },
        }),
      },
    );
    expect(created.status).toBe(200);
    const connection = await created.json();
    const probe = await fetch(
      `${installation.url}/api/management/v1/connections/${connection.id}/probe`,
      { method: "POST", headers: app.headers },
    );
    expect(probe.status).toBe(200);
    const group = await app.group("Tool users");
    const grant = await fetch(
      `${installation.url}/api/management/v1/access-groups/${group.id}/grants/${connection.id}`,
      {
        method: "PUT",
        headers: app.headers,
        body: JSON.stringify({ revision: group.revision, mode: "all" }),
      },
    );
    expect(grant.status).toBe(200);
    const tokens = await client.enroll(page, group.resource, group.password);
    const listed = await rpc(group.resource, tokens.access_token, "tools/list");
    expect(
      listed.result.tools.map((tool: { name: string }) => tool.name),
    ).toEqual(["patchbay.call", "patchbay.describe", "patchbay.search"]);
    const searched = await rpc(
      group.resource,
      tokens.access_token,
      "patchbay.search",
      { query: "search" },
    );
    expect(searched.result, JSON.stringify(searched)).toBeDefined();
    expect(searched.result.structuredContent.items).toHaveLength(1);
    const item = searched.result.structuredContent.items[0];
    expect(item).toMatchObject({
      connectionId: connection.id,
      connectionName: "Work",
      toolName: "search",
    });
    const described = await rpc(
      group.resource,
      tokens.access_token,
      "patchbay.describe",
      { connectionId: item.connectionId, toolId: item.toolId },
    );
    expect(described.result.structuredContent.inputSchema.required).toEqual([
      "query",
    ]);
    const result = await rpc(
      group.resource,
      tokens.access_token,
      "patchbay.call",
      {
        connectionId: item.connectionId,
        toolId: item.toolId,
        definitionFingerprint: item.definitionFingerprint,
        arguments: { query: "invoice" },
      },
    );
    expect(result.result.content).toEqual([
      { type: "text", text: "Selected account result" },
    ]);
    const malformed = await rpc(
      group.resource,
      tokens.access_token,
      "patchbay.call",
      {
        connectionId: item.connectionId,
        toolId: item.toolId,
        definitionFingerprint: item.definitionFingerprint,
        arguments: { query: 12 },
      },
    );
    expect(malformed.error?.data.code).toBe("INPUT_INVALID");
    expect(
      upstream.calls.filter((call) => call.method === "tools/call"),
    ).toMatchObject([{ authorization: "Bearer work-tool-secret-canary" }]);
  } finally {
    await client.close();
    await upstream.close();
  }
});

async function toolHarness(
  installation: Parameters<typeof consumerInstallation>[0],
  page: Parameters<Awaited<ReturnType<typeof controlledClient>>["enroll"]>[0],
) {
  const upstream = await upstreamFixture();
  const app = await consumerInstallation(installation);
  const client = await controlledClient(installation.url);
  async function create(
    name: string,
    source = upstream,
    protocolVersion = "2026-07-28",
  ) {
    const response = await fetch(
      `${installation.url}/api/management/v1/connections`,
      {
        method: "POST",
        headers: app.headers,
        body: JSON.stringify({
          name,
          providerName: "Memories",
          endpoint: source.endpoint,
          network: "internal",
          allowPlaintextCredentials: true,
          protocolVersion,
          credential: { type: "bearer", secret: `${name}-credential-canary` },
        }),
      },
    );
    expect(response.status).toBe(200);
    const saved = await response.json();
    const probe = await fetch(
      `${installation.url}/api/management/v1/connections/${saved.id}/probe`,
      { method: "POST", headers: app.headers },
    );
    expect(probe.status).toBe(200);
    return saved;
  }
  const work = await create("Work");
  const group = await app.group("Tool users");
  async function grant(connectionId: string, remove = false) {
    const inspected = await fetch(
      `${installation.url}/api/management/v1/access-groups/${group.id}`,
      { headers: app.headers },
    );
    const current = await inspected.json();
    const response = await fetch(
      `${installation.url}/api/management/v1/access-groups/${group.id}/grants/${connectionId}`,
      {
        method: remove ? "DELETE" : "PUT",
        headers: app.headers,
        body: JSON.stringify({
          revision: current.revision,
          ...(remove ? {} : { mode: "all" }),
        }),
      },
    );
    expect(response.status).toBe(200);
  }
  await grant(work.id);
  const tokens = await client.enroll(page, group.resource, group.password);
  const searched = await rpc(
    group.resource,
    tokens.access_token,
    "patchbay.search",
    { connectionId: work.id },
  );
  const item = searched.result.structuredContent.items[0];
  return {
    app,
    upstream,
    client,
    create,
    group,
    tokens,
    item,
    work,
    grant,
    rpc: (name: string, args: unknown = {}) => {
      return rpc(group.resource, tokens.access_token, name, args);
    },
    call: (overrides: Record<string, unknown> = {}) => {
      return rpc(group.resource, tokens.access_token, "patchbay.call", {
        connectionId: item.connectionId,
        toolId: item.toolId,
        definitionFingerprint: item.definitionFingerprint,
        arguments: { query: "invoice-private-argument-canary" },
        ...overrides,
      });
    },
    async close() {
      await client.close();
      await upstream.close();
    },
  };
}

test("output schema failures never forward provider content or hidden metadata", async ({
  installation,
  page,
}) => {
  const h = await toolHarness(installation, page);
  try {
    h.upstream.controls.tools = [
      {
        name: "search",
        inputSchema: {
          type: "object",
          properties: { query: { type: "string" } },
          required: ["query"],
        },
        outputSchema: { type: "integer" },
      },
    ];
    const searched = await h.rpc("patchbay.search", {
      connectionId: h.work.id,
    });
    const item = searched.result.structuredContent.items[0];
    h.upstream.controls.callResult = {
      resultType: "complete",
      content: [{ type: "text", text: "invalid-result-secret-canary" }],
      structuredContent: "wrong type",
      _meta: { secret: "hidden-metadata-secret-canary" },
      secret: "top-level-secret-canary",
    };
    const result = await h.call({
      definitionFingerprint: item.definitionFingerprint,
    });
    expect(result.error?.data.code).toBe("UPSTREAM_INVALID_RESULT");
    expect(JSON.stringify(result)).not.toContain("secret-canary");
    expect(
      h.upstream.calls.filter((call) => call.method === "tools/call"),
    ).toHaveLength(1);
  } finally {
    await h.close();
  }
});

test("unsupported task control cannot be hidden by the pinned result codec", async ({
  installation,
  page,
}) => {
  const h = await toolHarness(installation, page);
  try {
    h.upstream.controls.callResult = {
      resultType: "complete",
      content: [{ type: "text", text: "not-complete" }],
      task: { taskId: "hidden-task", status: "working" },
    };
    const result = await h.call();
    expect(result.error?.data).toMatchObject({
      code: "UPSTREAM_INVALID_RESULT",
      mayHaveExecuted: true,
    });
    expect(
      h.upstream.calls.filter((call) => call.method === "tools/call"),
    ).toHaveLength(1);
  } finally {
    await h.close();
  }
});

test("same-provider grants change live and guessed identifiers never dispatch", async ({
  installation,
  page,
}) => {
  const h = await toolHarness(installation, page);
  const privateUpstream = await upstreamFixture();
  try {
    const privateConnection = await h.create("Private", privateUpstream);
    const response = await fetch(
      `${installation.url}/api/management/v1/connections/${privateConnection.id}`,
      { headers: h.app.headers },
    );
    const inspected = await response.json();
    const privateTool = inspected.tools[0];
    const denied = await h.call({
      connectionId: privateConnection.id,
      toolId: privateTool.id,
      definitionFingerprint: privateTool.fingerprint,
    });
    expect(denied.error?.data.code).toBe("TOOL_UNAVAILABLE");
    const guessed = await h.call({
      toolId: "00000000-0000-4000-8000-000000000001",
    });
    expect(guessed.error?.data.code).toBe("TOOL_UNAVAILABLE");
    const override = await h.call({ groupId: h.group.id });
    expect(override.error?.data.code).toBe("INPUT_INVALID");
    expect(
      privateUpstream.calls.filter((call) => call.method === "tools/call"),
    ).toHaveLength(0);
    await h.grant(privateConnection.id);
    const searched = await h.rpc("patchbay.search");
    const external = externalSearchItems(
      searched.result.structuredContent.items,
    );
    expect(external.map((item) => item.connectionId).sort()).toEqual(
      [h.work.id, privateConnection.id].sort(),
    );
    const result = await h.call({
      connectionId: privateConnection.id,
      toolId: privateTool.id,
      definitionFingerprint: privateTool.fingerprint,
    });
    expect(result.result.content[0].text).toBe("Selected account result");
    expect(
      privateUpstream.calls.filter((call) => call.method === "tools/call"),
    ).toMatchObject([
      {
        authorization: "Bearer Private-credential-canary",
        arguments: { query: "invoice-private-argument-canary" },
      },
    ]);
    await h.grant(h.work.id, true);
    const before = h.upstream.calls.length;
    const removed = await h.call();
    expect(removed.error?.data.code).toBe("TOOL_UNAVAILABLE");
    expect(h.upstream.calls).toHaveLength(before);
    const describeRemoved = await h.rpc("patchbay.describe", {
      connectionId: h.item.connectionId,
      toolId: h.item.toolId,
    });
    expect(describeRemoved.error?.data.code).toBe("TOOL_UNAVAILABLE");
    await h.app.server.stop();
    const restarted = h.app.serve();
    await restarted.ready();
    const continued = await h.rpc("patchbay.search");
    expect(
      externalSearchItems(continued.result.structuredContent.items),
    ).toMatchObject([
      {
        connectionId: privateConnection.id,
        toolId: privateTool.id,
        definitionFingerprint: privateTool.fingerprint,
      },
    ]);
    expect(JSON.stringify(continued)).not.toContain("credential-canary");
  } finally {
    await h.close();
    await privateUpstream.close();
  }
});

test("grant removal wins held discovery while dispatched calls may finish", async ({
  installation,
  page,
}) => {
  const h = await toolHarness(installation, page);
  try {
    h.upstream.controls.holdList = true;
    const before = h.upstream.calls.filter(
      (call) => call.method === "tools/list",
    ).length;
    const preparing = h.call();
    await expect
      .poll(() => {
        return h.upstream.calls.filter((call) => call.method === "tools/list")
          .length;
      })
      .toBe(before + 1);
    await h.grant(h.work.id, true);
    h.upstream.release();
    h.upstream.controls.holdList = false;
    const denied = await preparing;
    expect(denied.error?.data.code).toBe("TOOL_UNAVAILABLE");
    expect(
      h.upstream.calls.filter((call) => call.method === "tools/call"),
    ).toHaveLength(0);
    await h.grant(h.work.id);
    h.upstream.controls.callMode = "hold";
    const dispatched = h.call();
    await expect
      .poll(() => {
        return h.upstream.calls.filter((call) => call.method === "tools/call")
          .length;
      })
      .toBe(1);
    await h.grant(h.work.id, true);
    h.upstream.release();
    delete h.upstream.controls.callMode;
    const result = await dispatched;
    expect(result.result.content[0].text).toBe("Selected account result");
    const deniedAgain = await h.call();
    expect(deniedAgain.error?.data.code).toBe("TOOL_UNAVAILABLE");
    expect(
      h.upstream.calls.filter((call) => call.method === "tools/call"),
    ).toHaveLength(1);
  } finally {
    await h.close();
  }
});

test("search cursors page deterministically and reject stale query or inventory", async ({
  installation,
  page,
}) => {
  const h = await toolHarness(installation, page);
  try {
    h.upstream.controls.tools = ["alpha", "beta", "gamma"].map((name) => {
      return {
        name,
        description: "Browse",
        inputSchema: { type: "object" },
      };
    });
    const first = await h.rpc("patchbay.search", { limit: 1 });
    expect(first.result.structuredContent.nextCursor).toEqual(
      expect.any(String),
    );
    const cursor = first.result.structuredContent.nextCursor;
    const second = await h.rpc("patchbay.search", { limit: 1, cursor });
    expect(second.result.structuredContent.items[0].toolId).not.toBe(
      first.result.structuredContent.items[0].toolId,
    );
    const mismatched = await h.rpc("patchbay.search", {
      query: "alpha",
      limit: 1,
      cursor,
    });
    expect(mismatched.error?.data.code).toBe("SEARCH_CHANGED");
    h.upstream.controls.tools.push({
      name: "delta",
      inputSchema: { type: "object" },
    });
    const stale = await h.rpc("patchbay.search", { limit: 1, cursor });
    expect(stale.error?.data.code).toBe("SEARCH_CHANGED");
    expect(
      h.upstream.calls.filter((call) => call.method === "tools/call"),
    ).toHaveLength(0);
  } finally {
    await h.close();
  }
});

test("rejected Connection credentials stay unusable and no error triggers an invocation retry", async ({
  installation,
  page,
}) => {
  const h = await toolHarness(installation, page);
  try {
    h.upstream.controls.callMode = "unauthorized";
    const first = await h.call();
    expect(first.error?.data).toMatchObject({
      code: "CONNECTION_REAUTH_REQUIRED",
      mayHaveExecuted: true,
    });
    expect(JSON.stringify(first)).not.toContain("secret-canary");
    delete h.upstream.controls.callMode;
    const before = h.upstream.calls.length;
    const second = await h.call();
    expect(second.error?.data.code).toBe("CONNECTION_REAUTH_REQUIRED");
    expect(h.upstream.calls).toHaveLength(before);
  } finally {
    await h.close();
  }
});

test("rejected credentials do not block discovery of other granted Connections", async ({
  installation,
  page,
}) => {
  const h = await toolHarness(installation, page);
  const rejectedUpstream = await upstreamFixture();
  try {
    const rejectedConnection = await h.create("Rejected", rejectedUpstream);
    await h.grant(rejectedConnection.id);
    rejectedUpstream.controls.mode = "unauthorized";
    h.upstream.controls.tools = [
      { name: "first", inputSchema: { type: "object" } },
      { name: "second", inputSchema: { type: "object" } },
    ];

    const first = await h.rpc("patchbay.search", { limit: 2 });
    expect(first.error, JSON.stringify(first)).toBeUndefined();
    const firstPage = first.result.structuredContent;
    expect(firstPage.items).toHaveLength(2);
    expect(firstPage.nextCursor).toBeTruthy();

    const next = await h.rpc("patchbay.search", {
      limit: 2,
      cursor: firstPage.nextCursor,
    });
    expect(next.error, JSON.stringify(next)).toBeUndefined();
    const nextPage = next.result.structuredContent;
    expect(nextPage.items).toHaveLength(2);
    expect(nextPage.nextCursor).toBeUndefined();
    const external = externalSearchItems([
      ...firstPage.items,
      ...nextPage.items,
    ]);
    expect(external.map((item) => item.toolName).sort()).toEqual([
      "first",
      "second",
    ]);
    expect(external.map((item) => item.connectionId)).toEqual([
      h.work.id,
      h.work.id,
    ]);

    const targeted = await h.rpc("patchbay.search", {
      connectionId: h.work.id,
    });
    expect(targeted.error, JSON.stringify(targeted)).toBeUndefined();
    expect(targeted.result.structuredContent.items).toHaveLength(2);
    const item = targeted.result.structuredContent.items[0];
    const called = await h.rpc("patchbay.call", {
      connectionId: item.connectionId,
      toolId: item.toolId,
      definitionFingerprint: item.definitionFingerprint,
      arguments: {},
    });
    expect(called.result.content).toEqual([
      { type: "text", text: "Selected account result" },
    ]);

    const requestsBefore = rejectedUpstream.calls.length;
    const rejected = await h.rpc("patchbay.search", {
      connectionId: rejectedConnection.id,
    });
    expect(rejected.error?.data.code).toBe("CONNECTION_REAUTH_REQUIRED");
    expect(rejectedUpstream.calls).toHaveLength(requestsBefore);
    expect(rejectedUpstream.sideEffects()).toBe(0);
    expect(JSON.stringify([first, next, targeted, rejected])).not.toContain(
      "secret-canary",
    );
  } finally {
    await rejectedUpstream.close();
    await h.close();
  }
});

for (const mode of ["unauthorized", "forbidden"] as const) {
  test(`discovery ${mode} disables the credential until Owner replacement`, async ({
    installation,
    page,
  }) => {
    const h = await toolHarness(installation, page);
    try {
      h.upstream.controls.mode = mode;
      const rejected = await h.rpc("patchbay.search");
      expect(rejected.error?.data).toMatchObject({
        code: "CONNECTION_REAUTH_REQUIRED",
      });
      expect(JSON.stringify(rejected)).not.toContain("secret-canary");
      const before = h.upstream.calls.length;
      h.upstream.controls.mode = "normal";
      const search = await h.rpc("patchbay.search");
      const describe = await h.rpc("patchbay.describe", {
        connectionId: h.item.connectionId,
        toolId: h.item.toolId,
      });
      const call = await h.call();
      for (const result of [search, describe, call]) {
        expect(result.error?.data.code).toBe("CONNECTION_REAUTH_REQUIRED");
      }
      expect(h.upstream.calls).toHaveLength(before);
      expect(h.upstream.sideEffects()).toBe(0);
      const base = `${installation.url}/api/management/v1/connections/${h.work.id}`;
      const inspected = await fetch(base, { headers: h.app.headers });
      const current = await inspected.json();
      expect(current.credential.status).toBe("reauth-required");
      const replaced = await fetch(base, {
        method: "PATCH",
        headers: h.app.headers,
        body: JSON.stringify({
          name: current.name,
          providerName: current.providerName,
          endpoint: current.endpoint,
          network: current.network,
          allowPlaintextCredentials: current.allowPlaintextCredentials,
          protocolVersion: current.protocolVersion,
          revision: current.revision,
          credential: { type: "bearer", secret: "replacement-secret-canary" },
        }),
      });
      expect(replaced.status).toBe(200);
      const refreshed = await h.rpc("patchbay.describe", {
        connectionId: h.item.connectionId,
        toolId: h.item.toolId,
      });
      const recovered = await h.call({
        definitionFingerprint:
          refreshed.result.structuredContent.definitionFingerprint,
      });
      expect(recovered.error).toBeUndefined();
      expect(
        h.upstream.calls.filter((entry) => entry.method === "tools/call"),
      ).toMatchObject([{ authorization: "Bearer replacement-secret-canary" }]);
    } finally {
      await h.close();
    }
  });
}

test("four active calls per Client Authorization reject extra work without queuing", async ({
  installation,
  page,
}) => {
  const h = await toolHarness(installation, page);
  const pending: Promise<unknown>[] = [];
  try {
    h.upstream.controls.callMode = "hold";
    for (let count = 1; count <= 4; count++) {
      pending.push(h.call());
      await expect
        .poll(() => {
          return h.upstream.calls.filter((call) => call.method === "tools/call")
            .length;
        })
        .toBe(count);
    }
    const fifth = h.call();
    const result = await Promise.race([
      fifth,
      new Promise<"queued">((resolve) => {
        return setTimeout(() => resolve("queued"), 1000);
      }),
    ]);
    expect(result).not.toBe("queued");
    if (result !== "queued") {
      expect(result.error?.data.code).toBe("SERVER_BUSY");
    }
    h.upstream.release();
    delete h.upstream.controls.callMode;
    await Promise.all(pending);
    const resumed = await h.call();
    expect(resumed.result.content[0].text).toBe("Selected account result");
  } finally {
    h.upstream.release();
    await h.close();
  }
});

test("search matches text beyond the compact description excerpt", async ({
  installation,
  page,
}) => {
  const h = await toolHarness(installation, page);
  try {
    h.upstream.controls.tools = [
      {
        name: "search",
        description: `${"x".repeat(350)} needle-after-excerpt`,
        inputSchema: { type: "object" },
      },
    ];
    const found = await h.rpc("patchbay.search", {
      query: "NEEDLE-AFTER-EXCERPT",
    });
    expect(found.result.structuredContent.items).toHaveLength(1);
    expect(found.result.structuredContent.items[0].description.length).toBe(
      300,
    );
  } finally {
    await h.close();
  }
});

test("intentional provider tool errors survive a declared success output schema", async ({
  installation,
  page,
}) => {
  const h = await toolHarness(installation, page);
  try {
    h.upstream.controls.tools = [
      {
        name: "search",
        inputSchema: { type: "object" },
        outputSchema: {
          type: "object",
          required: ["success"],
          properties: { success: { type: "boolean" } },
        },
      },
    ];
    const found = await h.rpc("patchbay.search", { connectionId: h.work.id });
    h.upstream.controls.callResult = {
      resultType: "complete",
      isError: true,
      content: [{ type: "text", text: "No invoice in selected account" }],
      _meta: { secret: "hidden-metadata-secret-canary" },
    };
    const result = await h.call({
      definitionFingerprint:
        found.result.structuredContent.items[0].definitionFingerprint,
    });
    expect(result.result).toMatchObject({
      isError: true,
      content: [{ type: "text", text: "No invoice in selected account" }],
    });
    expect(JSON.stringify(result)).not.toContain(
      "hidden-metadata-secret-canary",
    );
  } finally {
    await h.close();
  }
});

test("deep nested arguments are rejected before upstream dispatch", async ({
  installation,
  page,
}) => {
  const h = await toolHarness(installation, page);
  try {
    let nested: unknown = "leaf";
    for (let depth = 0; depth < 35; depth++) {
      nested = { nested };
    }
    const result = await h.call({ arguments: { query: "invoice", nested } });
    expect(result.error?.data.code).toBe("INPUT_INVALID");
    expect(
      h.upstream.calls.filter((call) => call.method === "tools/call"),
    ).toHaveLength(0);
  } finally {
    await h.close();
  }
});

for (const mode of [
  "forbidden",
  "rate-limited",
  "reset",
  "rpc-error",
] as const) {
  test(`upstream ${mode} is safe, uncertain after dispatch and never replayed`, async ({
    installation,
    page,
  }) => {
    const h = await toolHarness(installation, page);
    try {
      h.upstream.controls.callMode = mode;
      const result = await h.call();
      expect(result.error?.data).toMatchObject({
        code:
          mode === "forbidden"
            ? "CONNECTION_REAUTH_REQUIRED"
            : mode === "rate-limited"
              ? "UPSTREAM_RATE_LIMITED"
              : mode === "reset"
                ? "UPSTREAM_UNAVAILABLE"
                : "UPSTREAM_INVALID_RESULT",
        mayHaveExecuted: true,
      });
      expect(JSON.stringify(result)).not.toContain("secret-canary");
      expect(
        h.upstream.calls.filter((call) => call.method === "tools/call"),
      ).toHaveLength(1);
    } finally {
      await h.close();
    }
  });
}

for (const revision of ["2025-11-25", "2025-06-18", "2025-03-26"]) {
  test(`selected upstream ${revision} calls the exact Connection once`, async ({
    installation,
    page,
  }) => {
    const h = await toolHarness(installation, page);
    try {
      const legacy = await h.create("Legacy", h.upstream, revision);
      await h.grant(legacy.id);
      const found = await h.rpc("patchbay.search", { connectionId: legacy.id });
      const item = found.result.structuredContent.items[0];
      const result = await h.call({
        connectionId: legacy.id,
        toolId: item.toolId,
        definitionFingerprint: item.definitionFingerprint,
      });
      expect(result.result.content).toEqual([
        { type: "text", text: "Selected account result" },
      ]);
      expect(
        h.upstream.calls.filter((call) => call.method === "tools/call"),
      ).toMatchObject([{ authorization: "Bearer Legacy-credential-canary" }]);
    } finally {
      await h.close();
    }
  });
}

test("modern natural values and legacy scalar projection preserve safe content", async ({
  installation,
  page,
}) => {
  const h = await toolHarness(installation, page);
  const client = new Client(
    { name: "Modern tool fixture", version: "1" },
    {
      capabilities: {},
      versionNegotiation: {
        mode: { pin: "2026-07-28" },
        probe: { maxRetries: 0 },
      },
      supportedProtocolVersions: ["2026-07-28"],
    },
  );
  try {
    await client.connect(
      new StreamableHTTPClientTransport(new URL(h.group.resource), {
        requestInit: {
          headers: { Authorization: `Bearer ${h.tokens.access_token}` },
        },
        reconnectionOptions: {
          maxRetries: 0,
          initialReconnectionDelay: 100,
          maxReconnectionDelay: 100,
          reconnectionDelayGrowFactor: 1,
        },
      }),
    );
    const listed = await client.listTools({}, { cacheMode: "bypass" });
    expect(listed.tools).toHaveLength(3);
    expect(listed.ttlMs).toBe(0);
    expect(listed.cacheScope).toBe("private");
    for (const value of [null, 7, ["invoice"], { ok: true }]) {
      h.upstream.controls.callResult = {
        resultType: "complete",
        content: [
          {
            type: "text",
            text: "Provider data",
            annotations: { audience: ["user"], priority: 0.4 },
            _meta: { secret: "content-meta-secret-canary" },
          },
        ],
        structuredContent: value,
        _meta: { secret: "hidden-metadata-secret-canary" },
      };
      const modern = await client.callTool({
        name: "patchbay.call",
        arguments: {
          connectionId: h.item.connectionId,
          toolId: h.item.toolId,
          definitionFingerprint: h.item.definitionFingerprint,
          arguments: { query: "invoice" },
        },
      });
      expect(modern.structuredContent).toEqual(value);
      expect(JSON.stringify(modern)).not.toContain("secret-canary");
      const legacy = await h.call();
      expect(legacy.result.structuredContent).toEqual(
        value !== null && typeof value === "object" && !Array.isArray(value)
          ? value
          : { result: value },
      );
      expect(legacy.result.content).toContainEqual({
        type: "text",
        text: "Provider data",
        annotations: { audience: ["user"], priority: 0.4 },
      });
    }
  } finally {
    await client.close();
    await h.close();
  }
});

test("changed and missing definitions fail closed, reappearance retains identity before search", async ({
  installation,
  page,
}) => {
  const h = await toolHarness(installation, page);
  try {
    h.upstream.controls.tools = [
      {
        name: "search",
        description: "Changed behavior",
        inputSchema: {
          type: "object",
          properties: { query: { type: "integer" } },
          required: ["query"],
        },
      },
    ];
    const stale = await h.call();
    expect(stale.error?.data.code).toBe("TOOL_DEFINITION_CHANGED");
    const described = await h.rpc("patchbay.describe", {
      connectionId: h.item.connectionId,
      toolId: h.item.toolId,
    });
    expect(described.result.structuredContent.definitionFingerprint).not.toBe(
      h.item.definitionFingerprint,
    );
    const valid = await h.call({
      definitionFingerprint:
        described.result.structuredContent.definitionFingerprint,
      arguments: { query: 12 },
    });
    expect(valid.result.content).toHaveLength(1);
    h.upstream.controls.tools = [];
    const probe = await fetch(
      `${installation.url}/api/management/v1/connections/${h.work.id}/probe`,
      { method: "POST", headers: h.app.headers },
    );
    expect(probe.status).toBe(200);
    h.upstream.controls.tools = [
      { name: "search", inputSchema: { type: "object" } },
    ];
    const reappeared = await h.rpc("patchbay.describe", {
      connectionId: h.item.connectionId,
      toolId: h.item.toolId,
    });
    expect(reappeared.result.structuredContent.toolId).toBe(h.item.toolId);
    const direct = await h.call({
      definitionFingerprint:
        reappeared.result.structuredContent.definitionFingerprint,
    });
    expect(direct.result.content).toHaveLength(1);
    h.upstream.controls.tools = [
      { name: "search", inputSchema: { type: "object" } },
      { name: "search", inputSchema: { type: "object" } },
      { name: "safe", inputSchema: { type: "object" } },
    ];
    const duplicate = await h.call({
      definitionFingerprint:
        reappeared.result.structuredContent.definitionFingerprint,
    });
    expect(duplicate.error?.data.code).toBe("TOOL_UNAVAILABLE");
    const found = await h.rpc("patchbay.search");
    expect(
      externalSearchItems(found.result.structuredContent.items).map(
        (item: { toolName: string }) => item.toolName,
      ),
    ).toEqual(["safe"]);
    expect(
      h.upstream.calls.filter((call) => call.method === "tools/call"),
    ).toHaveLength(2);
  } finally {
    await h.close();
  }
});

test("call admission limits persist through restart and expire on the rolling minute", async ({
  installation,
  page,
}) => {
  const h = await toolHarness(installation, page);
  try {
    for (let index = 0; index < 119; index++) {
      const denied = await h.call({
        toolId: "00000000-0000-4000-8000-000000000001",
      });
      expect(denied.error?.data.code).toBe("TOOL_UNAVAILABLE");
    }
    const busy = await h.call();
    expect(busy.error?.data.code).toBe("SERVER_BUSY");
    await h.app.server.stop();
    const server = h.app.serve();
    await server.ready();
    const stillBusy = await h.call();
    expect(stillBusy.error?.data.code).toBe("SERVER_BUSY");
    await installation.advanceClock(60_001);
    const resumed = await h.call();
    expect(resumed.result.content).toHaveLength(1);
    expect(
      h.upstream.calls.filter((call) => call.method === "tools/call"),
    ).toHaveLength(1);
  } finally {
    await h.close();
  }
});

test("deadline after held preparation denies dispatch and shutdown aborts held upstream", async ({
  installation,
  page,
}) => {
  const h = await toolHarness(installation, page);
  try {
    h.upstream.controls.holdList = true;
    const before = h.upstream.calls.filter(
      (call) => call.method === "tools/list",
    ).length;
    const pending = h.call();
    await expect
      .poll(() => {
        return h.upstream.calls.filter((call) => call.method === "tools/list")
          .length;
      })
      .toBe(before + 1);
    await installation.advanceClock(60_001);
    h.upstream.release();
    h.upstream.controls.holdList = false;
    const expired = await pending;
    expect(expired.error?.data.code).toBe("CALL_TIMEOUT");
    expect(
      h.upstream.calls.filter((call) => call.method === "tools/call"),
    ).toHaveLength(0);
    h.upstream.controls.callMode = "hold";
    const held = h.call().catch(() => null);
    await expect
      .poll(() => {
        return h.upstream.calls.filter((call) => call.method === "tools/call")
          .length;
      })
      .toBe(1);
    const began = performance.now();
    await h.app.server.stop();
    expect(performance.now() - began).toBeLessThan(7500);
    await held;
    const restarted = h.app.serve();
    await restarted.ready();
    h.upstream.release();
    delete h.upstream.controls.callMode;
    const resumed = await h.call();
    expect(resumed.result.content).toHaveLength(1);
  } finally {
    h.upstream.release();
    await h.close();
  }
});

test("grant removal during final invocation DNS denies the native request start", async ({
  installation,
  page,
}) => {
  const h = await toolHarness(installation, page);
  const loader = join(installation.directory, "controlled-dns.mjs");
  const counter = join(installation.directory, "dns-count");
  const hold = join(installation.directory, "dns-hold");
  try {
    const endpoint = h.upstream.endpoint.replace(
      "127.0.0.1",
      "patchbay-fixture.test",
    );
    const edited = await fetch(
      `${installation.url}/api/management/v1/connections/${h.work.id}`,
      {
        method: "PATCH",
        headers: h.app.headers,
        body: JSON.stringify({
          revision: h.work.revision,
          name: "Work",
          providerName: "Memories",
          endpoint,
          network: "internal",
          allowPlaintextCredentials: true,
          protocolVersion: "2026-07-28",
          credential: { type: "bearer", secret: "Work-credential-canary" },
        }),
      },
    );
    expect(edited.status).toBe(200);
    await h.app.server.stop();
    await writeFile(counter, "0");
    await writeFile(
      loader,
      `import dns from "node:dns/promises";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { setTimeout } from "node:timers/promises";
const original = dns.lookup;
dns.lookup = async (hostname, options) => {
  if (hostname !== "patchbay-fixture.test") { return original(hostname, options); }
  const count = Number(readFileSync(${JSON.stringify(counter)}, "utf8")) + 1;
  writeFileSync(${JSON.stringify(counter)}, String(count));
  while (count === 4 && existsSync(${JSON.stringify(hold)})) { await setTimeout(10); }
  return [{ address: "127.0.0.1", family: 4 }];
};
syncBuiltinESMExports();`,
    );
    const server = installation.launch(
      [
        "serve",
        "--data-dir",
        installation.dataDir,
        "--port",
        String(installation.port),
        "--origin",
        installation.url,
        "--dev-consumer-oauth",
      ],
      false,
      undefined,
      { NODE_OPTIONS: `--import ${loader}` },
    );
    await server.ready();
    const probe = await fetch(
      `${installation.url}/api/management/v1/connections/${h.work.id}/probe`,
      { method: "POST", headers: h.app.headers },
    );
    expect(probe.status).toBe(200);
    const observed = await probe.json();
    await writeFile(counter, "0");
    await writeFile(hold, "hold final DNS");
    const pending = h.call({
      definitionFingerprint: observed.tools[0].fingerprint,
    });
    await expect
      .poll(async () => {
        const count = await readFile(counter, "utf8");
        return Number(count);
      })
      .toBe(4);
    expect(
      h.upstream.calls.filter((call) => call.method === "tools/call"),
    ).toHaveLength(0);
    await h.grant(h.work.id, true);
    await unlink(hold);
    const denied = await pending;
    expect(denied.error?.data.code).toBe("TOOL_UNAVAILABLE");
    expect(
      h.upstream.calls.filter((call) => call.method === "tools/call"),
    ).toHaveLength(0);
  } finally {
    await unlink(hold).catch(() => undefined);
    await h.close();
  }
});

for (const mode of [
  "oversize",
  "compressed-oversize",
  "wire-oversize",
  "malformed",
  "header-mismatch",
] as const) {
  test(`bounded ${mode} invocation results never partially forward or replay`, async ({
    installation,
    page,
  }) => {
    const h = await toolHarness(installation, page);
    try {
      h.upstream.controls.callMode = mode;
      const result = await h.call();
      expect(result.error?.data).toMatchObject({
        code: ["oversize", "compressed-oversize", "wire-oversize"].includes(
          mode,
        )
          ? "UPSTREAM_TOO_LARGE"
          : "UPSTREAM_INVALID_RESULT",
        mayHaveExecuted: true,
      });
      expect(JSON.stringify(result)).not.toContain("secret-canary");
      expect(h.upstream.sideEffects()).toBe(1);
      expect(
        h.upstream.calls.filter((call) => call.method === "tools/call"),
      ).toHaveLength(1);
    } finally {
      await h.close();
    }
  });
}

test("modern disconnect aborts waiting and releases the active call slot", async ({
  installation,
  page,
}) => {
  const h = await toolHarness(installation, page);
  const client = new Client(
    { name: "Cancelled modern client", version: "1" },
    {
      capabilities: {},
      versionNegotiation: {
        mode: { pin: "2026-07-28" },
        probe: { maxRetries: 0 },
      },
      supportedProtocolVersions: ["2026-07-28"],
    },
  );
  try {
    await client.connect(
      new StreamableHTTPClientTransport(new URL(h.group.resource), {
        requestInit: {
          headers: { Authorization: `Bearer ${h.tokens.access_token}` },
        },
        reconnectionOptions: {
          maxRetries: 0,
          initialReconnectionDelay: 100,
          maxReconnectionDelay: 100,
          reconnectionDelayGrowFactor: 1,
        },
      }),
    );
    h.upstream.controls.callMode = "hold";
    const cancel = new AbortController();
    const pending = client.callTool(
      {
        name: "patchbay.call",
        arguments: {
          connectionId: h.item.connectionId,
          toolId: h.item.toolId,
          definitionFingerprint: h.item.definitionFingerprint,
          arguments: { query: "cancelled-private-argument-canary" },
        },
      },
      { signal: cancel.signal },
    );
    await expect.poll(() => h.upstream.sideEffects()).toBe(1);
    cancel.abort("cancellation-reason-secret-canary");
    await expect(pending).rejects.toThrow();
    await expect.poll(() => h.upstream.activeInvocations()).toBe(0);
    h.upstream.release();
    delete h.upstream.controls.callMode;
    const resumed = await h.call();
    expect(resumed.result.content).toHaveLength(1);
    expect(h.upstream.sideEffects()).toBe(2);
    await h.app.server.stop();
    const output = await h.app.server.result();
    expect(output.stdout + output.stderr).not.toContain("secret-canary");
    expect(output.stdout + output.stderr).not.toContain(
      "private-argument-canary",
    );
  } finally {
    h.upstream.release();
    await client.close();
    await h.close();
  }
});

test("cursors cannot cross independent Client Authorizations", async ({
  installation,
  page,
}) => {
  const h = await toolHarness(installation, page);
  try {
    h.upstream.controls.tools = ["first", "second"].map((name) => {
      return {
        name,
        inputSchema: { type: "object" },
      };
    });
    const first = await h.rpc("patchbay.search", { limit: 1 });
    const secondAuthorization = await h.client.enroll(page, h.group.resource);
    const cross = await rpc(
      h.group.resource,
      secondAuthorization.access_token,
      "patchbay.search",
      { limit: 1, cursor: first.result.structuredContent.nextCursor },
    );
    expect(cross.error?.data.code).toBe("SEARCH_CHANGED");
    const own = await rpc(
      h.group.resource,
      secondAuthorization.access_token,
      "patchbay.search",
      { limit: 1 },
    );
    expect(own.result.structuredContent.items).toHaveLength(1);
  } finally {
    await h.close();
  }
});

test("installation active capacity is shared by independent Client Authorizations", async ({
  installation,
  page,
}) => {
  const h = await toolHarness(installation, page);
  const pending: Promise<unknown>[] = [];
  try {
    const credentials = [h.tokens];
    for (let index = 0; index < 4; index++) {
      const enrolled = await h.client.enroll(page, h.group.resource);
      credentials.push(enrolled);
    }
    h.upstream.controls.callMode = "hold";
    let dispatched = 0;
    for (const tokens of credentials.slice(0, 4)) {
      for (let slot = 0; slot < 4; slot++) {
        pending.push(
          rpc(h.group.resource, tokens.access_token, "patchbay.call", {
            connectionId: h.item.connectionId,
            toolId: h.item.toolId,
            definitionFingerprint: h.item.definitionFingerprint,
            arguments: { query: "capacity" },
          }),
        );
        dispatched++;
        await expect.poll(() => h.upstream.sideEffects()).toBe(dispatched);
      }
    }
    const fifth = credentials[4];
    expect(fifth).toBeDefined();
    const refused = await rpc(
      h.group.resource,
      fifth?.access_token ?? "",
      "patchbay.call",
      {
        connectionId: h.item.connectionId,
        toolId: h.item.toolId,
        definitionFingerprint: h.item.definitionFingerprint,
        arguments: { query: "capacity" },
      },
    );
    expect(refused.error?.data.code).toBe("SERVER_BUSY");
    expect(h.upstream.sideEffects()).toBe(16);
    h.upstream.release();
    delete h.upstream.controls.callMode;
    await Promise.all(pending);
    const resumed = await h.call();
    expect(resumed.result.content).toHaveLength(1);
  } finally {
    h.upstream.release();
    await h.close();
  }
});

test("installation rolling admission ceiling combines independent authorizations", async ({
  installation,
  page,
}) => {
  const h = await toolHarness(installation, page);
  try {
    const credentials = [h.tokens];
    for (let index = 0; index < 5; index++) {
      const enrolled = await h.client.enroll(page, h.group.resource);
      credentials.push(enrolled);
    }
    for (const [index, tokens] of credentials.slice(0, 5).entries()) {
      for (let attempt = 0; attempt < (index === 0 ? 119 : 120); attempt++) {
        const denied = await rpc(
          h.group.resource,
          tokens.access_token,
          "patchbay.call",
          {
            connectionId: h.item.connectionId,
            toolId: "00000000-0000-4000-8000-000000000001",
            definitionFingerprint: h.item.definitionFingerprint,
            arguments: {},
          },
        );
        expect(denied.error?.data.code).toBe("TOOL_UNAVAILABLE");
      }
    }
    const last = credentials[5];
    const busy = await rpc(
      h.group.resource,
      last?.access_token ?? "",
      "patchbay.call",
      {
        connectionId: h.item.connectionId,
        toolId: h.item.toolId,
        definitionFingerprint: h.item.definitionFingerprint,
        arguments: { query: "capacity" },
      },
    );
    expect(busy.error?.data.code).toBe("SERVER_BUSY");
    expect(h.upstream.sideEffects()).toBe(0);
    await installation.advanceClock(60_001);
    const resumed = await h.call();
    expect(resumed.result.content).toHaveLength(1);
  } finally {
    await h.close();
  }
});

test("the sixty-second total deadline aborts a dispatched call without replay", async ({
  installation,
  page,
}) => {
  test.setTimeout(75_000);
  const h = await toolHarness(installation, page);
  try {
    h.upstream.controls.callMode = "hold";
    const began = performance.now();
    const result = await h.call();
    const elapsed = performance.now() - began;
    expect(result.error?.data).toMatchObject({
      code: "CALL_TIMEOUT",
      mayHaveExecuted: true,
    });
    expect(elapsed).toBeGreaterThan(59_000);
    expect(elapsed).toBeLessThan(65_000);
    expect(h.upstream.sideEffects()).toBe(1);
    h.upstream.release();
    delete h.upstream.controls.callMode;
    const resumed = await h.call();
    expect(resumed.result.content).toHaveLength(1);
  } finally {
    h.upstream.release();
    await h.close();
  }
});

test("permitted media and resource-link data retain safe fields without dereferencing", async ({
  installation,
  page,
}) => {
  const h = await toolHarness(installation, page);
  try {
    const content = [
      { type: "text", text: "Provider private data" },
      { type: "image", data: "aA==", mimeType: "image/png" },
      { type: "audio", data: "aA==", mimeType: "audio/wav" },
      {
        type: "resource_link",
        uri: "https://example.invalid/private-file",
        name: "Invoice",
        mimeType: "application/pdf",
        icons: [
          { src: "https://example.invalid/icon.png", mimeType: "image/png" },
        ],
      },
      {
        type: "resource",
        resource: {
          uri: "memories://private/1",
          mimeType: "text/plain",
          text: "Selected resource",
        },
      },
    ];
    h.upstream.controls.callResult = {
      resultType: "complete",
      content,
      _meta: { secret: "internal-meta-secret-canary" },
    };
    const result = await h.call();
    expect(result.result.content).toEqual(content);
    expect(JSON.stringify(result)).not.toContain("internal-meta-secret-canary");
    expect(h.upstream.sideEffects()).toBe(1);
  } finally {
    await h.close();
  }
});

test("supported primitive header mirrors use only the prepared tool and Connection", async ({
  installation,
  page,
}) => {
  const h = await toolHarness(installation, page);
  try {
    h.upstream.controls.tools = [
      {
        name: "search",
        inputSchema: {
          type: "object",
          properties: { query: { type: "string", "x-mcp-header": "Label" } },
          required: ["query"],
          additionalProperties: false,
        },
      },
    ];
    const found = await h.rpc("patchbay.search", { connectionId: h.work.id });
    const result = await h.call({
      definitionFingerprint:
        found.result.structuredContent.items[0].definitionFingerprint,
    });
    expect(result.result.content).toHaveLength(1);
    expect(
      h.upstream.calls.filter((call) => call.method === "tools/call"),
    ).toMatchObject([
      {
        authorization: "Bearer Work-credential-canary",
        mirroredLabel: "invoice-private-argument-canary",
      },
    ]);
    h.upstream.controls.tools = [
      {
        name: "search",
        inputSchema: {
          type: "object",
          properties: {
            query: { type: "string", "x-mcp-header": "Authorization" },
          },
        },
      },
    ];
    const unsupported = await h.call();
    expect(unsupported.error?.data.code).toBe("TOOL_UNAVAILABLE");
    expect(h.upstream.sideEffects()).toBe(1);
  } finally {
    await h.close();
  }
});

test("unsupported task envelopes and routing overrides fail before invocation", async ({
  installation,
  page,
}) => {
  const h = await toolHarness(installation, page);
  try {
    for (const extra of [
      { task: { ttl: 60_000 } },
      { groupId: h.group.id },
      { endpoint: h.upstream.endpoint },
    ]) {
      const result = await rpc(
        h.group.resource,
        h.tokens.access_token,
        "patchbay.call",
        {
          connectionId: h.item.connectionId,
          toolId: h.item.toolId,
          definitionFingerprint: h.item.definitionFingerprint,
          arguments: { query: "invoice" },
        },
        extra,
      );
      expect(result.error?.data.code).toBe("INPUT_INVALID");
    }
    expect(h.upstream.sideEffects()).toBe(0);
  } finally {
    await h.close();
  }
});

test("the final transport handshake shares the ten-second discovery budget", async ({
  installation,
  page,
}) => {
  const h = await toolHarness(installation, page);
  try {
    h.upstream.controls.holdDiscoverNumber =
      h.upstream.calls.filter((call) => call.method === "server/discover")
        .length + 2;
    const began = performance.now();
    const pending = h.call().catch(() => null);
    const result = await Promise.race([
      pending,
      new Promise<"waiting">((resolve) => {
        return setTimeout(() => resolve("waiting"), 12_000);
      }),
    ]);
    expect(result).not.toBe("waiting");
    if (result !== "waiting") {
      expect(result?.error?.data.code).toBe("CALL_TIMEOUT");
    }
    expect(performance.now() - began).toBeLessThan(12_000);
    expect(h.upstream.sideEffects()).toBe(0);
  } finally {
    h.upstream.release();
    await h.close();
  }
});

test("a completed response arriving after the deadline retains dispatch uncertainty", async ({
  installation,
  page,
}) => {
  const h = await toolHarness(installation, page);
  try {
    h.upstream.controls.callMode = "hold";
    const pending = h.call();
    await expect.poll(() => h.upstream.sideEffects()).toBe(1);
    await installation.advanceClock(60_001);
    h.upstream.release();
    delete h.upstream.controls.callMode;
    const result = await pending;
    expect(result.error?.data).toMatchObject({
      code: "CALL_TIMEOUT",
      mayHaveExecuted: true,
    });
    expect(h.upstream.sideEffects()).toBe(1);
  } finally {
    h.upstream.release();
    await h.close();
  }
});

test("RFC7009 revocation wins held discovery without affecting another authorization", async ({
  installation,
  page,
}) => {
  const h = await toolHarness(installation, page);
  try {
    const other = await h.client.enroll(page, h.group.resource);
    h.upstream.controls.holdList = true;
    const before = h.upstream.calls.filter(
      (call) => call.method === "tools/list",
    ).length;
    const pending = h.call();
    await expect
      .poll(() => {
        return h.upstream.calls.filter((call) => call.method === "tools/list")
          .length;
      })
      .toBe(before + 1);
    const revoke = await fetch(`${installation.url}/oauth/revoke`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: h.client.id,
        token: h.tokens.refresh_token,
      }),
    });
    expect(revoke.status).toBe(200);
    h.upstream.release();
    h.upstream.controls.holdList = false;
    const denied = await pending;
    expect(denied.error?.data.code).toBe("TOOL_UNAVAILABLE");
    expect(h.upstream.sideEffects()).toBe(0);
    const allowed = await rpc(
      h.group.resource,
      other.access_token,
      "patchbay.call",
      {
        connectionId: h.item.connectionId,
        toolId: h.item.toolId,
        definitionFingerprint: h.item.definitionFingerprint,
        arguments: { query: "other authorization" },
      },
    );
    expect(allowed.result.content).toHaveLength(1);
    expect(h.upstream.sideEffects()).toBe(1);
  } finally {
    h.upstream.release();
    await h.close();
  }
});
