import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { builtInPatchbayConnection } from "@patchbay/contracts";
import type { Page } from "@playwright/test";
import Database from "better-sqlite3";
import { controlledClient } from "./consumer-client.js";
import { consumerInstallation } from "./consumer-installation.js";
import { expect, test } from "./installation.js";
import { identifier, issue, login, password } from "./management.js";
import { upstreamFixture } from "./upstream.js";

const activityUserAgent = "ActivityClient/1.0 <script>";

async function activityHarness(
  installation: Parameters<typeof consumerInstallation>[0],
  page: Page,
  clientLabel = "Activity client <script>",
  runtime: string[] = [],
) {
  const upstream = await upstreamFixture();
  const app = await consumerInstallation(
    installation,
    installation.url,
    runtime,
  );
  const client = await controlledClient(installation.url, clientLabel);
  const root = `${installation.url}/api/management/v1`;
  async function request(path: string, method = "GET", input?: unknown) {
    const response = await fetch(`${root}/${path}`, {
      method,
      headers: app.headers,
      ...(input === undefined ? {} : { body: JSON.stringify(input) }),
    });
    return response;
  }
  const created = await request("connections", "POST", {
    name: "Activity Work",
    providerName: "Memories",
    endpoint: upstream.endpoint,
    network: "internal",
    allowPlaintextCredentials: true,
    protocolVersion: "2026-07-28",
    credential: { type: "bearer", secret: "activity-credential-secret-canary" },
  });
  expect(created.status).toBe(200);
  const work = await created.json();
  const group = await app.group("Activity users");
  const grant = await request(
    `access-groups/${group.id}/grants/${work.id}`,
    "PUT",
    {
      revision: group.revision,
      mode: "all",
    },
  );
  expect(grant.status).toBe(200);
  const tokens = await client.enroll(page, group.resource, group.password);
  async function rpc(
    name: string,
    args: unknown,
    signal?: AbortSignal,
    headers: Record<string, string> = {},
  ) {
    const response = await fetch(group.resource, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${tokens.access_token}`,
        "MCP-Protocol-Version": "2025-06-18",
        "User-Agent": activityUserAgent,
        ...headers,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 10,
        method: "tools/call",
        params: { name, arguments: args },
      }),
      ...(signal ? { signal } : {}),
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
  const found = await rpc("patchbay.search", { connectionId: work.id });
  const item = found.result.structuredContent.items[0];
  return {
    app,
    upstream,
    client,
    group,
    work,
    tokens,
    item,
    request,
    rpc,
    call(
      overrides: Record<string, unknown> = {},
      signal?: AbortSignal,
      headers?: Record<string, string>,
    ) {
      return rpc(
        "patchbay.call",
        {
          connectionId: item.connectionId,
          toolId: item.toolId,
          definitionFingerprint: item.definitionFingerprint,
          arguments: { query: "activity-argument-secret-canary" },
          ...overrides,
        },
        signal,
        headers,
      );
    },
    async history(query = "") {
      const response = await request(`activity${query}`);
      expect(response.status).toBe(200);
      return response.json();
    },
    async close() {
      await client.close();
      await upstream.close();
    },
  };
}

test("Owner history exposes safe metadata for a successful actual OAuth tool call", async ({
  installation,
  page,
}) => {
  const h = await activityHarness(installation, page);
  try {
    const called = await h.call();
    expect(called.result.content).toHaveLength(1);
    const history = await h.history();
    expect(history.items).toHaveLength(1);
    expect(history.items[0]).toMatchObject({
      groupId: h.group.id,
      connectionId: h.work.id,
      toolId: h.item.toolId,
      outcome: "success",
      mayHaveExecuted: false,
      clientIpAddress: "127.0.0.1",
      clientUserAgent: activityUserAgent,
    });
    expect(history.items[0].authorizationId).toBeTruthy();
    expect(history.items[0].startedAt).toEqual(expect.any(Number));
    expect(history.items[0].durationMs).toBeGreaterThanOrEqual(0);
    expect(h.upstream.sideEffects()).toBe(1);
    expect(JSON.stringify(history)).not.toContain("secret-canary");
  } finally {
    await h.close();
  }
});

test("Activity write failure reports dispatch uncertainty only for the upstream call", async ({
  installation,
  page,
}) => {
  const h = await activityHarness(installation, page);
  try {
    const target = {
      connectionId: builtInPatchbayConnection.id,
      toolId: builtInPatchbayConnection.shortcutList.id,
    };
    const described = await h.rpc("patchbay.describe", target);
    const list = () => {
      return h.rpc("patchbay.call", {
        ...target,
        definitionFingerprint:
          described.result.structuredContent.definitionFingerprint,
        arguments: {},
      });
    };
    const initialCatalog = await list();
    expect(initialCatalog.result.structuredContent.complete).toBe(true);

    const database = new Database(
      join(installation.dataDir, "patchbay.sqlite"),
      {
        fileMustExist: true,
      },
    );
    try {
      database.exec(`
        CREATE TRIGGER fail_activity_insert BEFORE INSERT ON tool_call_outcome
        BEGIN SELECT RAISE(ABORT, 'activity-write-fault-fixture'); END
      `);
    } finally {
      database.close();
    }

    const local = await list();
    expect(local.error.data).not.toHaveProperty("mayHaveExecuted");
    expect(local.error).toMatchObject({
      code: -32603,
      message: "Call metadata could not be saved.",
      data: { code: "INTERNAL_ERROR", correlationId: expect.any(String) },
    });
    expect(local).not.toHaveProperty("result");
    expect(h.upstream.sideEffects()).toBe(0);

    const upstream = await h.call();
    expect(upstream.error).toMatchObject({
      code: -32603,
      message:
        "Call metadata could not be saved. Inspect provider state before retrying.",
      data: {
        code: "INTERNAL_ERROR",
        correlationId: expect.any(String),
        mayHaveExecuted: true,
      },
    });
    expect(upstream).not.toHaveProperty("result");
    expect(h.upstream.sideEffects()).toBe(1);
  } finally {
    await h.close();
  }
});

test("Activity records socket IP and bounded User-Agent for successful and denied calls without trusting forwarding headers", async ({
  installation,
  page,
}) => {
  const harness = await activityHarness(installation, page);
  try {
    for (const userAgent of [activityUserAgent, "", "a".repeat(1400)]) {
      await harness.call({}, undefined, {
        "User-Agent": userAgent,
        "X-Forwarded-For": "203.0.113.10",
        "X-Real-IP": "203.0.113.11",
        Forwarded: 'for="203.0.113.12";host=spoofed.invalid',
      });
      const history = await harness.history();
      expect(history.items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            clientIpAddress: "127.0.0.1",
            clientUserAgent: userAgent.slice(0, 1024) || null,
            outcome: "success",
          }),
        ]),
      );
      expect(JSON.stringify(history)).not.toContain("203.0.113.");
      expect(JSON.stringify(history)).not.toContain("spoofed.invalid");
    }
    const denied = await harness.call({ arguments: { query: 1 } });
    const history = await harness.history(
      `?correlationId=${denied.error.data.correlationId}`,
    );
    expect(history.items).toHaveLength(1);
    expect(history.items[0]).toMatchObject({
      clientIpAddress: "127.0.0.1",
      clientUserAgent: activityUserAgent,
      outcome: "denied",
    });
    expect(harness.upstream.sideEffects()).toBe(3);
  } finally {
    await harness.close();
  }
});

for (const proxy of ["127.0.0.1", "192.0.2.100"]) {
  test(`Activity uses forwarded addresses only through configured proxy ${proxy} and stops at an untrusted hop`, async ({
    installation,
    page,
  }) => {
    const harness = await activityHarness(installation, page, undefined, [
      "--activity-trusted-proxies",
      proxy,
    ]);
    try {
      const cases: Array<[string, string]> = [
        ["198.51.100.20", "198.51.100.20"],
        ["203.0.113.8, 198.51.100.20", "198.51.100.20"],
        ["203.0.113.8, 198.51.100.20, 127.0.0.1", "198.51.100.20"],
        ["203.0.113.8, 2001:db8::20", "2001:db8::20"],
        ["::ffff:198.51.100.20", "198.51.100.20"],
        ["", "127.0.0.1"],
        ["unknown", "127.0.0.1"],
        ["198.51.100.20:443", "127.0.0.1"],
        ["198.51.100.20, invalid", "127.0.0.1"],
        [Array(17).fill("198.51.100.20").join(","), "127.0.0.1"],
        ["a".repeat(1025), "127.0.0.1"],
      ];
      for (const [forwarded, expected] of cases) {
        const denied = await harness.call(
          { arguments: { query: 1 } },
          undefined,
          { "X-Forwarded-For": forwarded },
        );
        expect(denied.error.data.code).toBe("INPUT_INVALID");
        const history = await harness.history(
          `?correlationId=${denied.error.data.correlationId}`,
        );
        expect(history.items).toHaveLength(1);
        expect(history.items[0]).toMatchObject({
          clientIpAddress: proxy === "127.0.0.1" ? expected : "127.0.0.1",
          clientUserAgent: activityUserAgent,
          outcome: "denied",
        });
      }
      expect(harness.upstream.sideEffects()).toBe(0);
    } finally {
      await harness.close();
    }
  });
}

test("quiet history expires at exactly thirty days and retains newer records through restart", async ({
  installation,
  page,
}) => {
  const began = Date.now();
  await installation.freezeClock(began);
  const h = await activityHarness(installation, page);
  try {
    await h.call();
    await installation.advanceClock(1);
    await h.call();
    await installation.advanceClock(30 * 86400_000 - 2);
    h.app.headers.Cookie = await login(installation.url);
    const before = await h.history();
    expect(before.items).toHaveLength(2);
    await installation.advanceClock(1);
    const boundary = await h.history();
    expect(boundary.items).toHaveLength(1);
    expect(boundary.items[0].startedAt).toBe(began + 1);
    await h.app.server.stop();
    const server = h.app.serve();
    await server.ready();
    const restarted = await h.history();
    expect(restarted.items).toEqual(boundary.items);
    await installation.advanceClock(1);
    const expired = await h.history();
    expect(expired.items).toEqual([]);
    expect(h.upstream.sideEffects()).toBe(2);
  } finally {
    await h.close();
  }
});

test("Activity upgrades existing history with unavailable client metadata and captures it for new calls", async ({
  installation,
  page,
}) => {
  const harness = await activityHarness(installation, page);
  try {
    await harness.call();
    const original = await harness.history();
    await harness.app.server.stop();
    const database = new Database(
      join(installation.dataDir, "patchbay.sqlite"),
    );
    try {
      // Recreate the previous release's schema on a stopped installation.
      // Assertions use public history after the normal startup migration.
      database.transaction(() => {
        database.exec(
          "ALTER TABLE tool_call_outcome DROP COLUMN client_ip_address",
        );
        database.exec(
          "ALTER TABLE tool_call_outcome DROP COLUMN client_user_agent",
        );
        database.exec(
          "DELETE FROM __drizzle_migrations WHERE created_at = (SELECT max(created_at) FROM __drizzle_migrations)",
        );
      })();
    } finally {
      database.close();
    }
    const server = harness.app.serve();
    await server.ready();
    const retained = await harness.history();
    expect(retained.items).toEqual([
      {
        ...original.items[0],
        clientIpAddress: null,
        clientUserAgent: null,
      },
    ]);
    await harness.call();
    const history = await harness.history();
    expect(history.items).toHaveLength(2);
    expect(history.items).toEqual(
      expect.arrayContaining([
        retained.items[0],
        expect.objectContaining({
          clientIpAddress: "127.0.0.1",
          clientUserAgent: activityUserAgent,
        }),
      ]),
    );
    expect(harness.upstream.sideEffects()).toBe(2);
  } finally {
    await harness.close();
  }
});

test("history retains call-time labels after rename/deletion without identifying guessed targets", async ({
  installation,
  page,
}) => {
  const h = await activityHarness(installation, page);
  try {
    await h.call();
    const denied = await h.call({
      toolId: "00000000-0000-4000-8000-000000000001",
    });
    expect(denied.error.data.code).toBe("TOOL_UNAVAILABLE");
    const currentResponse = await h.request(`access-groups/${h.group.id}`);
    const current = await currentResponse.json();
    const renamed = await h.request(`access-groups/${h.group.id}`, "PATCH", {
      name: "Renamed group",
      revision: current.revision,
    });
    expect(renamed.status).toBe(200);
    const removed = await h.request(`connections/${h.work.id}`, "DELETE", {
      revision: h.work.revision,
    });
    expect(removed.status).toBe(200);
    const history = await h.history();
    const success = history.items.find(
      (item: { outcome: string }) => item.outcome === "success",
    );
    expect(success).toMatchObject({
      groupName: "Activity users",
      clientLabel: "Activity client <script>",
      connectionName: "Activity Work",
      toolName: "search",
    });
    const denial = history.items.find(
      (item: { outcome: string }) => item.outcome === "denied",
    );
    expect(denial).toMatchObject({
      connectionName: null,
      toolName: null,
      id: denied.error.data.correlationId,
    });
    expect(h.upstream.sideEffects()).toBe(1);
  } finally {
    await h.close();
  }
});

test("history distinguishes tool, provider, denied, timeout and uncertain dispatched outcomes without payloads", async ({
  installation,
  page,
}) => {
  const h = await activityHarness(installation, page);
  try {
    h.upstream.controls.callResult = {
      resultType: "complete",
      content: [{ type: "text", text: "activity-result-secret-canary" }],
      isError: true,
    };
    const tool = await h.call();
    expect(tool.result.isError).toBe(true);
    delete h.upstream.controls.callResult;
    h.upstream.controls.mode = "malformed";
    const provider = await h.call();
    expect(provider.error.data.mayHaveExecuted).toBeUndefined();
    h.upstream.controls.mode = "normal";
    const denied = await h.call({ arguments: { query: 1 } });
    h.upstream.controls.callMode = "rate-limited";
    const uncertain = await h.call();
    expect(uncertain.error.data.mayHaveExecuted).toBe(true);
    delete h.upstream.controls.callMode;
    h.upstream.controls.holdList = true;
    const lists = h.upstream.calls.filter(
      (call) => call.method === "tools/list",
    ).length;
    const pending = h.call();
    await expect
      .poll(
        () =>
          h.upstream.calls.filter((call) => call.method === "tools/list")
            .length,
      )
      .toBe(lists + 1);
    await installation.advanceClock(60_001);
    h.upstream.release();
    h.upstream.controls.holdList = false;
    const timedOut = await pending;
    expect(timedOut.error.data.code).toBe("CALL_TIMEOUT");
    const history = await h.history();
    expect(history.items).toHaveLength(5);
    for (const [response, outcome] of [
      [provider, "provider-error"],
      [denied, "denied"],
      [uncertain, "unknown-after-dispatch"],
      [timedOut, "timed-out"],
    ] as const) {
      const item = history.items.find(
        (item: { id: string }) => item.id === response.error.data.correlationId,
      );
      expect(item).toMatchObject({
        outcome,
        code: response.error.data.code,
        mayHaveExecuted: outcome === "unknown-after-dispatch",
      });
    }
    expect(
      history.items.some(
        (item: { outcome: string }) => item.outcome === "tool-error",
      ),
    ).toBe(true);
    expect(h.upstream.sideEffects()).toBe(2);
    const credential = await issue(installation.url, h.app.cookie);
    const cli = await installation
      .launch(
        ["activity", "list", "--url", installation.url],
        false,
        undefined,
        { PATCHBAY_MANAGEMENT_TOKEN: credential.token },
      )
      .result();
    expect(cli.code).toBe(0);
    expect(cli.stdout).toContain("unknown-after-dispatch");
    await h.app.server.stop();
    const output = await h.app.server.result();
    const ordinary =
      JSON.stringify(history) +
      cli.stdout +
      cli.stderr +
      output.stdout +
      output.stderr;
    for (const canary of [
      "activity-argument-secret-canary",
      "activity-result-secret-canary",
      "activity-credential-secret-canary",
      "upstream-error-secret-canary",
      "upstream-header-secret-canary",
      credential.token,
      h.tokens.access_token,
      h.tokens.refresh_token,
      h.group.password,
      password,
    ]) {
      expect(ordinary).not.toContain(canary);
    }
  } finally {
    h.upstream.release();
    await h.close();
  }
});

test("modern cancellation before and after dispatch records safe cancellation or uncertainty without replay", async ({
  installation,
  page,
}) => {
  const h = await activityHarness(installation, page);
  const client = new Client(
    { name: "Activity cancellation", version: "1" },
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
          headers: {
            Authorization: `Bearer ${h.tokens.access_token}`,
            "User-Agent": activityUserAgent,
          },
        },
        reconnectionOptions: {
          maxRetries: 0,
          initialReconnectionDelay: 100,
          maxReconnectionDelay: 100,
          reconnectionDelayGrowFactor: 1,
        },
      }),
    );
    for (const dispatched of [false, true]) {
      h.upstream.controls.holdList = !dispatched;
      if (dispatched) {
        h.upstream.controls.callMode = "hold";
      }
      const lists = h.upstream.calls.filter(
        (call) => call.method === "tools/list",
      ).length;
      const controller = new AbortController();
      const pending = client.callTool(
        {
          name: "patchbay.call",
          arguments: {
            connectionId: h.item.connectionId,
            toolId: h.item.toolId,
            definitionFingerprint: h.item.definitionFingerprint,
            arguments: { query: "cancel-argument-secret-canary" },
          },
        },
        { signal: controller.signal },
      );
      if (dispatched) {
        await expect.poll(() => h.upstream.sideEffects()).toBe(1);
      } else {
        await expect
          .poll(
            () =>
              h.upstream.calls.filter((call) => call.method === "tools/list")
                .length,
          )
          .toBe(lists + 1);
      }
      controller.abort("cancel-reason-secret-canary");
      await expect(pending).rejects.toThrow();
      await expect
        .poll(async () => {
          const history = await h.history();
          return history.items.some(
            (item: { outcome: string }) =>
              item.outcome ===
              (dispatched ? "unknown-after-dispatch" : "cancelled"),
          );
        })
        .toBe(true);
      h.upstream.release();
      h.upstream.controls.holdList = false;
      delete h.upstream.controls.callMode;
    }
    const history = await h.history();
    expect(history.items).toHaveLength(2);
    for (const item of history.items) {
      expect(item).toMatchObject({
        clientIpAddress: "127.0.0.1",
        clientUserAgent: activityUserAgent,
      });
    }
    expect(h.upstream.sideEffects()).toBe(1);
    expect(JSON.stringify(history)).not.toContain("secret-canary");
  } finally {
    h.upstream.release();
    await client.close();
    await h.close();
  }
});

test("Owner filters and authenticated keyset pages are bounded and reject malformed or mismatched cursors", async ({
  installation,
  page,
}) => {
  const h = await activityHarness(installation, page);
  try {
    await h.call();
    const denied = await h.call({ arguments: { query: 1 } });
    expect(denied.error.data.code).toBe("INPUT_INVALID");
    await h.call();
    const first = await h.history("?limit=1");
    expect(first.items).toHaveLength(1);
    expect(first.nextCursor).toEqual(expect.any(String));
    await h.call();
    const second = await h.history(
      `?limit=1&cursor=${encodeURIComponent(first.nextCursor)}`,
    );
    expect(second.items).toHaveLength(1);
    expect(second.items[0].id).not.toBe(first.items[0].id);
    const filtered = await h.history(
      `?outcome=denied&groupId=${h.group.id}&connectionId=${h.work.id}`,
    );
    expect(filtered.items).toHaveLength(1);
    expect(filtered.items[0].id).toBe(denied.error.data.correlationId);
    for (const query of [
      "limit=0",
      "limit=101",
      "limit=no",
      "outcome=invalid",
      "groupId=invalid",
      "from=invalid",
      "from=2030-01-01T00%3A00%3A00Z&to=2020-01-01T00%3A00%3A00Z",
      "unknown=secret-canary",
      "limit=1&limit=2",
      "cursor=invalid",
      `limit=1&outcome=denied&cursor=${encodeURIComponent(first.nextCursor)}`,
    ]) {
      const response = await h.request(`activity?${query}`);
      expect(response.status, query).toBe(400);
      const text = await response.text();
      expect(text).not.toContain("secret-canary");
    }
    const absent = await fetch(
      `${installation.url}/api/management/v1/activity`,
    );
    expect(absent.status).toBe(401);
    const consumer = await fetch(
      `${installation.url}/api/management/v1/activity`,
      { headers: { Authorization: `Bearer ${h.tokens.access_token}` } },
    );
    expect(consumer.status).toBe(401);
    expect(h.upstream.sideEffects()).toBe(3);
  } finally {
    await h.close();
  }
});

test("time filters compare instants across equivalent ISO fractional precision", async ({
  installation,
  page,
}) => {
  const began = Math.floor(Date.now() / 1000) * 1000 + 100;
  const preciseInstant = new Date(began).toISOString();
  const shorterInstant = preciseInstant.replace(".100Z", ".1Z");
  await installation.freezeClock(began);
  const h = await activityHarness(installation, page);
  try {
    await h.call();
    const exact = await h.history(
      `?from=${encodeURIComponent(shorterInstant)}&to=${encodeURIComponent(preciseInstant)}`,
    );
    expect(exact.items).toHaveLength(1);
  } finally {
    await h.close();
  }
});

test("authenticated online CLI exposes the same filtered safe Activity and useful invalid-input errors", async ({
  installation,
  page,
}) => {
  const h = await activityHarness(installation, page);
  try {
    const denied = await h.call({ arguments: { query: 1 } });
    const credential = await issue(installation.url, h.app.cookie);
    const cli = (flags: string[]) => {
      return installation
        .launch(
          ["activity", "list", "--url", installation.url, "--json", ...flags],
          false,
          undefined,
          { PATCHBAY_MANAGEMENT_TOKEN: credential.token },
        )
        .result();
    };
    const listed = await cli(["--outcome", "denied", "--group-id", h.group.id]);
    expect(listed.code).toBe(0);
    const history = JSON.parse(listed.stdout);
    expect(history.items).toHaveLength(1);
    expect(history.items[0].id).toBe(denied.error.data.correlationId);
    const invalid = await cli(["--limit", "0"]);
    expect(invalid.code).toBe(1);
    const invalidOutput = JSON.parse(invalid.stderr);
    expect(invalidOutput.error.message).toContain("Activity");
    expect(listed.stdout + listed.stderr + invalid.stderr).not.toContain(
      "secret-canary",
    );
    expect(history.items[0]).toMatchObject({
      clientIpAddress: "127.0.0.1",
      clientUserAgent: activityUserAgent,
    });
    const readable = await installation
      .launch(
        ["activity", "list", "--url", installation.url],
        false,
        undefined,
        { PATCHBAY_MANAGEMENT_TOKEN: credential.token },
      )
      .result();
    expect(readable.code).toBe(0);
    expect(readable.stdout).toContain('IP "127.0.0.1"');
    expect(readable.stdout).toContain(`User-Agent "${activityUserAgent}"`);
    expect(h.upstream.sideEffects()).toBe(0);
    const cliDir = join(installation.directory, "activity-cli");
    const enrolled = await installation
      .launch(
        [
          "auth",
          "login",
          "--url",
          installation.url,
          "--profile",
          "activity",
          "--cli-dir",
          cliDir,
          "--token-stdin",
          "--json",
        ],
        false,
        credential.token,
      )
      .result();
    expect(enrolled.code).toBe(0);
    const profiled = await installation
      .launch([
        "activity",
        "list",
        "--profile",
        "activity",
        "--cli-dir",
        cliDir,
        "--correlation-id",
        denied.error.data.correlationId,
        "--json",
      ])
      .result();
    expect(profiled.code).toBe(0);
    const profiledHistory = JSON.parse(profiled.stdout);
    expect(profiledHistory.items).toEqual(history.items);
  } finally {
    await h.close();
  }
});

test("stale Owner sessions and credentials cannot read history and old cursors fail after an Owner generation change", async ({
  installation,
  page,
}) => {
  const h = await activityHarness(installation, page);
  try {
    await h.call();
    await h.call();
    const first = await h.history("?limit=1");
    const credential = await issue(installation.url, h.app.cookie);
    for (const headers of [
      { ...h.app.headers, Origin: "https://foreign.invalid" },
      { ...h.app.headers, Authorization: `Bearer ${credential.token}` },
      { Authorization: `Bearer ${h.group.password}` },
    ]) {
      const denied = await fetch(
        `${installation.url}/api/management/v1/activity`,
        { headers },
      );
      expect([401, 403]).toContain(denied.status);
      const body = await denied.text();
      expect(body).not.toContain(h.group.id);
    }
    const changed = await h.request("owner/change", "POST", {
      identifier,
      password,
      currentPassword: password,
    });
    expect(changed.status).toBe(200);
    const staleSession = await h.request("activity");
    expect(staleSession.status).toBe(401);
    const staleCredential = await fetch(
      `${installation.url}/api/management/v1/activity`,
      { headers: { Authorization: `Bearer ${credential.token}` } },
    );
    expect(staleCredential.status).toBe(401);
    h.app.headers.Cookie = await login(installation.url);
    const oldCursor = await h.request(
      `activity?limit=1&cursor=${encodeURIComponent(first.nextCursor)}`,
    );
    expect(oldCursor.status).toBe(400);
    const retained = await h.history();
    expect(retained.items).toHaveLength(2);
    expect(h.upstream.sideEffects()).toBe(2);
  } finally {
    await h.close();
  }
});

test("dashboard Activity shows escaped call metadata and retains failed filters through refresh", async ({
  installation,
  page,
}, testInfo) => {
  const h = await activityHarness(installation, page);
  try {
    await h.call();
    const denied = await h.call({ arguments: { query: 1 } });
    await page.goto(`${installation.url}/login`);
    await page.getByLabel("Email", { exact: true }).fill(identifier);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Connections", exact: true }),
    ).toBeVisible();
    const loaded = page.waitForResponse(async (response) => {
      if (
        !response.url().includes("/_serverFn/") ||
        response.request().method() !== "GET"
      ) {
        return false;
      }
      const body = await response.text();
      return body.includes("durationMs");
    });
    await page.getByRole("link", { name: "Activity", exact: true }).click();
    const historyRequest = await loaded;
    await expect(
      page.getByRole("heading", { name: "Activity", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Activity client <script>", { exact: false }).first(),
    ).toBeVisible();
    await page.getByText("Filters", { exact: true }).click();
    await page.getByText("Filter by ID or time", { exact: true }).click();
    await page
      .getByLabel("Correlation ID", { exact: true })
      .fill(denied.error.data.correlationId);
    await page
      .getByRole("button", { name: "Apply filters", exact: true })
      .click();
    await expect(page.locator("[data-activity-call]")).toHaveCount(1);
    await expect(page.getByText("Denied", { exact: true })).toBeVisible();
    const historyPath = new URL(historyRequest.url()).pathname;
    await page.route(`**${historyPath}*`, (route) => route.abort("failed"));
    await page
      .getByRole("button", { name: "Refresh Activity", exact: true })
      .click();
    await expect(page.getByRole("alert")).toBeVisible();
    await page.getByLabel("Access Group ID", { exact: true }).fill(h.group.id);
    await page.evaluate(() => {
      window.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(
      page.getByLabel("Access Group ID", { exact: true }),
    ).toHaveValue(h.group.id);
    await expect(
      page.getByLabel("Correlation ID", { exact: true }),
    ).toHaveValue(denied.error.data.correlationId);
    await page.unroute(`**${historyPath}*`);
    await page
      .getByRole("button", { name: "Apply filters", exact: true })
      .click();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.locator("[data-activity-call]")).toHaveCount(1);
    await page.getByRole("button", { name: "Filters", exact: true }).click();
    await expect(
      page.getByLabel("Correlation ID", { exact: true }),
    ).toBeHidden();
    await page.getByRole("button", { name: "Filters", exact: true }).click();
    await expect(
      page.getByLabel("Correlation ID", { exact: true }),
    ).toHaveValue(denied.error.data.correlationId);
    await expect(
      page.getByLabel("Access Group ID", { exact: true }),
    ).toHaveValue(h.group.id);
    await page.getByRole("button", { name: "Filters", exact: true }).click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: testInfo.outputPath("activity-desktop.png"),
      fullPage: true,
      animations: "disabled",
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: testInfo.outputPath("activity-mobile.png"),
      fullPage: true,
      animations: "disabled",
    });
    const fitsViewport = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
    expect(fitsViewport).toBe(true);
    const requestHeaders = await historyRequest.request().allHeaders();
    const { cookie: _cookie, ...anonymousHeaders } = requestHeaders;
    const anonymous = await fetch(historyRequest.url(), {
      headers: anonymousHeaders,
    });
    expect(anonymous.status).toBe(401);
    const anonymousText = await anonymous.text();
    expect(anonymousText).not.toContain(h.group.id);
    const foreign = await fetch(historyRequest.url(), {
      headers: { ...requestHeaders, origin: "https://foreign.invalid" },
    });
    expect(foreign.status).toBe(403);
    const credential = await issue(installation.url, h.app.cookie);
    const bearer = await fetch(historyRequest.url(), {
      headers: {
        ...anonymousHeaders,
        authorization: `Bearer ${credential.token}`,
      },
    });
    expect(bearer.status).toBe(401);
    const loggedOut = await h.request("owner/logout-all", "POST");
    expect(loggedOut.status).toBe(200);
    await page
      .getByRole("button", { name: "Refresh Activity", exact: true })
      .click();
    await expect(page).toHaveURL(`${installation.url}/login`);
    await expect(page.locator("[data-activity-call]")).toHaveCount(0);
    const replay = await fetch(historyRequest.url(), {
      headers: requestHeaders,
    });
    expect(replay.status).toBe(401);
  } finally {
    await h.close();
  }
});

test("dashboard page search and CSV preserve metadata while neutralizing client-supplied spreadsheet formulas", async ({
  installation,
  page,
}, testInfo) => {
  const label = '=HYPERLINK("https://example.invalid","client")';
  const harness = await activityHarness(installation, page, label);
  try {
    await harness.call({}, undefined, { "User-Agent": label });
    await page.goto(`${installation.url}/login`);
    await page.getByLabel("Email", { exact: true }).fill(identifier);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("link", { name: "Activity", exact: true }).click();
    await expect(page.locator("[data-activity-call]")).toHaveCount(1);
    await expect(
      page.getByRole("columnheader", { name: "IP address", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("columnheader", { name: "User-Agent", exact: true }),
    ).toBeVisible();
    const search = page.getByLabel("Search loaded Activity page", {
      exact: true,
    });
    await search.fill("not-a-real-tool");
    await expect(page.locator("[data-activity-call]")).toHaveCount(0);
    await search.fill("Activity Work");
    await expect(page.locator("[data-activity-call]")).toHaveCount(1);
    await search.fill("127.0.0.1");
    await expect(page.locator("[data-activity-call]")).toHaveCount(1);
    await search.fill("HYPERLINK");
    await expect(page.locator("[data-activity-call]")).toHaveCount(1);
    const downloading = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "Export page CSV", exact: true })
      .click();
    const download = await downloading;
    const exportedPath = testInfo.outputPath("activity.csv");
    await download.saveAs(exportedPath);
    const csv = await readFile(exportedPath, "utf8");
    expect(csv).toContain(`"'${label.replaceAll('"', '""')}"`);
    expect(csv).toContain('"IP address","User-Agent"');
    expect(csv).toContain('"127.0.0.1"');
    expect(csv.match(/HYPERLINK/g)).toHaveLength(2);
    expect(csv.match(/"'=HYPERLINK/g)).toHaveLength(2);
    expect(csv).toContain('"Activity Work"');
    expect(csv).not.toContain("activity-argument-secret-canary");
    expect(csv).not.toContain("activity-credential-secret-canary");
    await page.getByRole("button", { name: /Details for/ }).click();
    await expect(
      page.getByRole("heading", { name: "Call diagnostics", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText(harness.item.toolId, { exact: true }),
    ).toBeVisible();
  } finally {
    await harness.close();
  }
});

test("a timeout after provider handoff remains unknown in public history with one invocation", async ({
  installation,
  page,
}) => {
  const h = await activityHarness(installation, page);
  try {
    h.upstream.controls.callMode = "hold";
    const pending = h.call();
    await expect.poll(() => h.upstream.sideEffects()).toBe(1);
    await installation.advanceClock(60_001);
    h.upstream.release();
    const response = await pending;
    expect(response.error.data).toMatchObject({
      code: "CALL_TIMEOUT",
      mayHaveExecuted: true,
    });
    const history = await h.history(
      `?correlationId=${response.error.data.correlationId}`,
    );
    expect(history.items).toHaveLength(1);
    expect(history.items[0]).toMatchObject({
      outcome: "unknown-after-dispatch",
      code: "CALL_TIMEOUT",
      mayHaveExecuted: true,
    });
    expect(h.upstream.sideEffects()).toBe(1);
  } finally {
    h.upstream.release();
    await h.close();
  }
});

test("same-time keyset pages cover each record once and all exact-identity filters work", async ({
  installation,
  page,
}) => {
  const began = Math.floor(Date.now() / 1000) * 1000;
  const preciseInstant = new Date(began).toISOString();
  const shorterInstant = preciseInstant.replace(".000Z", "Z");
  await installation.freezeClock(began);
  const h = await activityHarness(installation, page);
  try {
    for (let call = 0; call < 3; call++) {
      await h.call();
    }
    const first = await h.history("?limit=1");
    const second = await h.history(
      `?limit=1&cursor=${encodeURIComponent(first.nextCursor)}`,
    );
    const third = await h.history(
      `?limit=1&cursor=${encodeURIComponent(second.nextCursor)}`,
    );
    const ids = [first, second, third].map((page) => page.items[0].id);
    expect(new Set(ids).size).toBe(3);
    expect(third.nextCursor).toBeUndefined();
    const authorizationId = first.items[0].authorizationId;
    const filtered = await h.history(
      `?authorizationId=${authorizationId}&toolId=${h.item.toolId}&outcome=success&from=${encodeURIComponent(shorterInstant)}&to=${encodeURIComponent(preciseInstant)}&limit=100`,
    );
    expect(filtered.items).toHaveLength(3);
    const absent = await h.history(
      "?connectionId=00000000-0000-4000-8000-000000000001",
    );
    expect(absent.items).toEqual([]);
    expect(h.upstream.sideEffects()).toBe(3);
  } finally {
    await h.close();
  }
});

test("known unavailable targets have no resolved labels and direct rediscovery still works", async ({
  installation,
  page,
}) => {
  const h = await activityHarness(installation, page);
  try {
    h.upstream.controls.tools = [];
    const newlyMissing = await h.call();
    expect(newlyMissing.error.data.code).toBe("TOOL_UNAVAILABLE");
    const newlyMissingHistory = await h.history(
      `?correlationId=${newlyMissing.error.data.correlationId}`,
    );
    expect(newlyMissingHistory.items[0]).toMatchObject({
      connectionName: null,
      toolName: null,
    });
    const probe = await h.request(`connections/${h.work.id}/probe`, "POST");
    expect(probe.status).toBe(200);
    const denied = await h.call();
    expect(denied.error.data.code).toBe("TOOL_UNAVAILABLE");
    const history = await h.history(
      `?correlationId=${denied.error.data.correlationId}`,
    );
    expect(history.items).toHaveLength(1);
    expect(history.items[0]).toMatchObject({
      outcome: "denied",
      connectionName: null,
      toolName: null,
    });
    expect(h.upstream.sideEffects()).toBe(0);
    delete h.upstream.controls.tools;
    const resumed = await h.call();
    expect(resumed.result.content).toHaveLength(1);
    expect(h.upstream.sideEffects()).toBe(1);
  } finally {
    await h.close();
  }
});
