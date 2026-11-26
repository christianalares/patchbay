import { readFile, rm, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Installation } from "@patchbay/services";
import type { Page } from "@playwright/test";

type PolicyInventory = ReturnType<Installation["toolPolicies"]["inventory"]>;

import { controlledClient } from "./consumer-client.js";
import { consumerInstallation } from "./consumer-installation.js";
import { expect, test } from "./installation.js";
import { identifier, issue, password } from "./management.js";
import { externalSearchItems } from "./search-inventory.js";
import { upstreamFixture } from "./upstream.js";

async function openOwnerPolicyGroup(page: Page, url: string) {
  await page.goto(`${url}/login`);
  await page.getByLabel("Email", { exact: true }).fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("link", { name: "Access Groups", exact: true }).click();
  await page
    .getByRole("link", { name: "Inspect Policy users", exact: true })
    .click();
}

async function expectManagementSuccess(request: Promise<{ status: number }>) {
  const response = await request;
  expect(response.status).toBe(200);
}

async function rpc(
  resource: string,
  token: string,
  name: string,
  args: unknown = {},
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
      method: "tools/call",
      params: { name, arguments: args },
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

async function policyHarness(
  installation: Parameters<typeof consumerInstallation>[0],
  page: Parameters<Awaited<ReturnType<typeof controlledClient>>["enroll"]>[0],
) {
  const upstream = await upstreamFixture();
  const app = await consumerInstallation(installation);
  const client = await controlledClient(installation.url);
  const root = `${installation.url}/api/management/v1`;
  async function request(path: string, method = "GET", input?: unknown) {
    const response = await fetch(`${root}/${path}`, {
      method,
      headers: app.headers,
      ...(input === undefined ? {} : { body: JSON.stringify(input) }),
    });
    const body = await response.json();
    return { status: response.status, body };
  }
  const created = await request("connections", "POST", {
    name: "Work",
    providerName: "Memories",
    endpoint: upstream.endpoint,
    network: "internal",
    allowPlaintextCredentials: true,
    protocolVersion: "2026-07-28",
    credential: { type: "bearer", secret: "Work-policy-credential-canary" },
  });
  expect(created.status).toBe(200);
  const work = created.body;
  const probe = await request(`connections/${work.id}/probe`, "POST");
  expect(probe.status).toBe(200);
  const group = await app.group("Policy users");
  async function mode(mode: string) {
    const current = await request(`access-groups/${group.id}`);
    return request(`access-groups/${group.id}/grants/${work.id}`, "PUT", {
      revision: current.body.revision,
      mode,
    });
  }
  await expectManagementSuccess(mode("all"));
  const tokens = await client.enroll(page, group.resource, group.password);
  const search = (connectionId?: string) => {
    return rpc(group.resource, tokens.access_token, "patchbay.search", {
      connectionId,
    });
  };
  const searched = await search(work.id);
  const item = searched.result.structuredContent.items[0];
  return {
    ...app,
    createGroup: app.group,
    upstream,
    client,
    work,
    group,
    item,
    request,
    mode,
    search,
    tokens,
    call: (target = item, args: unknown = { query: "invoice" }) => {
      return rpc(group.resource, tokens.access_token, "patchbay.call", {
        connectionId: work.id,
        toolId: target.toolId,
        definitionFingerprint: target.definitionFingerprint,
        arguments: args,
      });
    },
    async close() {
      await client.close();
      await upstream.close();
    },
  };
}

test("Selected tools mode immediately denies a cached client until selected", async ({
  installation,
  page,
}) => {
  const h = await policyHarness(installation, page);
  try {
    const initial = await h.call();
    expect(initial.result).toBeDefined();
    const changed = await h.mode("selected");
    expect(changed.status).toBe(200);
    const denied = await h.call();
    expect(denied.error?.data.code).toBe("TOOL_UNAVAILABLE");
    const searched = await h.search();
    expect(
      externalSearchItems(searched.result.structuredContent.items),
    ).toEqual([]);
    expect(h.upstream.sideEffects()).toBe(1);
  } finally {
    await h.close();
  }
});

test("Owner selection admits only the exact current tool and explicit block wins", async ({
  installation,
  page,
}) => {
  const h = await policyHarness(installation, page);
  try {
    await expectManagementSuccess(h.mode("selected"));
    const path = `access-groups/${h.group.id}/grants/${h.work.id}/tools`;
    const inventory = await h.request(path);
    expect(inventory.status).toBe(200);
    const tool = inventory.body.tools[0];
    expect(tool.effective).toEqual({ allowed: false, reason: "not-selected" });
    const selected = await h.request(`${path}/${tool.id}`, "PUT", {
      revision: inventory.body.revision,
      definitionFingerprint: tool.fingerprint,
      observationRevision: tool.observationRevision,
      selected: true,
    });
    expect(selected.status).toBe(200);
    expect(selected.body.tools[0].effective).toEqual({
      allowed: true,
      reason: "selected",
    });
    const permitted = await h.call();
    expect(permitted.result).toBeDefined();
    const blocked = await h.request(`${path}/${tool.id}`, "PUT", {
      revision: selected.body.revision,
      definitionFingerprint: tool.fingerprint,
      observationRevision: tool.observationRevision,
      blocked: true,
    });
    expect(blocked.status).toBe(200);
    const denied = await h.call();
    expect(denied.error?.data.code).toBe("TOOL_UNAVAILABLE");
    expect(h.upstream.sideEffects()).toBe(1);
  } finally {
    await h.close();
  }
});

test("Read-only requires Owner classification and selection never overrides its ceiling", async ({
  installation,
  page,
}) => {
  const h = await policyHarness(installation, page);
  try {
    h.upstream.controls.tools = [
      {
        name: "get_records",
        description: "Claimed read",
        annotations: { readOnlyHint: true },
        inputSchema: { type: "object" },
      },
    ];
    const refreshed = await h.search(h.work.id);
    const item = refreshed.result.structuredContent.items[0];
    await expectManagementSuccess(h.mode("read-only"));
    const path = `access-groups/${h.group.id}/grants/${h.work.id}/tools`;
    const inventory = await h.request(path);
    const tool = inventory.body.tools.find(
      (tool: { name: string }) => tool.name === "get_records",
    );
    expect(tool.classification).toMatchObject({
      value: "unknown",
      provenance: "unreviewed",
    });
    const selected = await h.request(`${path}/${tool.id}`, "PUT", {
      revision: inventory.body.revision,
      definitionFingerprint: tool.fingerprint,
      observationRevision: tool.observationRevision,
      selected: true,
    });
    expect(selected.status).toBe(200);
    const denied = await h.call(item, {});
    expect(denied.error?.data.code).toBe("TOOL_UNAVAILABLE");
    const classified = await h.request(
      `connections/${h.work.id}/tools/${tool.id}/classification`,
      "PUT",
      {
        definitionFingerprint: tool.fingerprint,
        observationRevision: tool.observationRevision,
        classification: "read-only",
        classificationRevision: tool.classificationRevision,
      },
    );
    expect(classified.status).toBe(200);
    const permitted = await h.call(item, {});
    expect(permitted.result).toBeDefined();
    const mutating = await h.request(
      `connections/${h.work.id}/tools/${tool.id}/classification`,
      "PUT",
      {
        definitionFingerprint: tool.fingerprint,
        observationRevision: tool.observationRevision,
        classification: "mutating",
        classificationRevision: classified.body.classificationRevision,
      },
    );
    expect(mutating.status).toBe(200);
    const deniedAgain = await h.call(item, {});
    expect(deniedAgain.error?.data.code).toBe("TOOL_UNAVAILABLE");
    await expectManagementSuccess(h.mode("all"));
    const allMutating = await h.call(item, {});
    expect(allMutating.result).toBeDefined();
    expect(h.upstream.sideEffects()).toBe(2);
  } finally {
    await h.close();
  }
});

for (const change of [
  "description",
  "schema",
  "annotation",
  "route",
  "account",
  "missing",
] as const) {
  test(`${change} changes invalidate approvals durably and stale Owner writes fail`, async ({
    installation,
    page,
  }) => {
    const h = await policyHarness(installation, page);
    try {
      const path = `access-groups/${h.group.id}/grants/${h.work.id}/tools`;
      const inventory = await h.request(path);
      const tool = inventory.body.tools[0];
      const input = {
        definitionFingerprint: tool.fingerprint,
        observationRevision: tool.observationRevision,
      };
      await expectManagementSuccess(
        h.request(`${path}/${tool.id}`, "PUT", {
          ...input,
          revision: inventory.body.revision,
          selected: true,
          blocked: true,
        }),
      );
      await expectManagementSuccess(
        h.request(
          `connections/${h.work.id}/tools/${tool.id}/classification`,
          "PUT",
          {
            ...input,
            classificationRevision: tool.classificationRevision,
            classification: "read-only",
          },
        ),
      );
      const original = {
        name: "search",
        description: "Search the selected account",
        inputSchema: {
          type: "object",
          properties: { query: { type: "string" } },
          required: ["query"],
        },
      };
      if (change === "route" || change === "account") {
        const connection = await h.request(`connections/${h.work.id}`);
        const {
          id: _id,
          revision,
          tools: _tools,
          credential: _credential,
          catalog,
          sourceIdentity: _sourceIdentity,
          credentialScopes: _credentialScopes,
          ...settings
        } = connection.body;
        expect(catalog).toBeNull();
        const edited = await h.request(`connections/${h.work.id}`, "PATCH", {
          ...settings,
          revision,
          endpoint:
            change === "route"
              ? `${h.upstream.endpoint}/changed-route`
              : settings.endpoint,
          credential: {
            type: "bearer",
            secret:
              change === "account"
                ? "Replacement-account-canary"
                : "Work-policy-credential-canary",
          },
        });
        expect(edited.status).toBe(200);
      } else {
        h.upstream.controls.tools =
          change === "missing"
            ? []
            : [
                {
                  ...original,
                  ...(change === "description"
                    ? { description: "Revised description" }
                    : {}),
                  ...(change === "schema"
                    ? {
                        inputSchema: {
                          type: "object",
                          properties: { query: { type: "integer" } },
                          required: ["query"],
                        },
                      }
                    : {}),
                  ...(change === "annotation"
                    ? { annotations: { readOnlyHint: true } }
                    : {}),
                },
              ];
      }
      const probe = await h.request(`connections/${h.work.id}/probe`, "POST");
      expect(probe.status).toBe(200);
      const changed = await h.request(path);
      const current = changed.body.tools[0];
      expect(current.id).toBe(tool.id);
      expect(current.blocked).toBe(true);
      expect(current.selection.state).toBe("invalidated");
      expect(current.classification).toMatchObject({
        value: "unknown",
        saved: { state: "invalidated" },
      });
      const stale = await h.request(`${path}/${tool.id}`, "PUT", {
        ...input,
        revision: changed.body.revision,
        selected: true,
      });
      expect(stale.body.error.code).toBe("TOOL_POLICY_CHANGED");
      const staleClassification = await h.request(
        `connections/${h.work.id}/tools/${tool.id}/classification`,
        "PUT",
        {
          ...input,
          classificationRevision: current.classificationRevision,
          classification: "read-only",
        },
      );
      expect(staleClassification.body.error.code).toBe("TOOL_POLICY_CHANGED");
      if (change === "missing") {
        h.upstream.controls.tools = [original];
        await expectManagementSuccess(
          h.request(`connections/${h.work.id}/probe`, "POST"),
        );
      }
      const restored = await h.request(path);
      const latest = restored.body.tools[0];
      expect(latest.id).toBe(tool.id);
      expect(latest.blocked).toBe(true);
      const unblocked = await h.request(`${path}/${tool.id}`, "PUT", {
        definitionFingerprint: latest.fingerprint,
        observationRevision: latest.observationRevision,
        revision: restored.body.revision,
        blocked: false,
      });
      expect(unblocked.status).toBe(200);
      await expectManagementSuccess(h.mode("selected"));
      const deniedSelection = await h.call();
      expect(deniedSelection.error?.data.code).toBe("TOOL_UNAVAILABLE");
      await expectManagementSuccess(h.mode("read-only"));
      const deniedClassification = await h.call();
      expect(deniedClassification.error?.data.code).toBe("TOOL_UNAVAILABLE");
      expect(h.upstream.sideEffects()).toBe(0);
      await expectManagementSuccess(h.mode("all"));
      const described = await rpc(
        h.group.resource,
        h.tokens.access_token,
        "patchbay.describe",
        { connectionId: h.work.id, toolId: latest.id },
      );
      expect(described.result).toBeDefined();
      const fresh = {
        toolId: latest.id,
        definitionFingerprint:
          described.result.structuredContent.definitionFingerprint,
      };
      const allowed = await h.call(fresh, {
        query: change === "schema" ? 12 : "invoice",
      });
      expect(allowed.result).toBeDefined();
      expect(h.upstream.sideEffects()).toBe(1);
    } finally {
      await h.close();
    }
  });
}

test("management CLI configures modes, selections, blocks and global classification with safe stale feedback", async ({
  installation,
  page,
}) => {
  const h = await policyHarness(installation, page);
  try {
    const credential = await issue(installation.url, h.cookie);
    const environment = { PATCHBAY_MANAGEMENT_TOKEN: credential.token };
    async function command(operation: string, input?: unknown) {
      return installation
        .launch(
          [
            "tool-policy",
            operation,
            "--url",
            installation.url,
            "--group-id",
            h.group.id,
            "--connection-id",
            h.work.id,
            ...(operation === "inspect"
              ? []
              : ["--tool-id", h.item.toolId, "--input-stdin"]),
            "--json",
          ],
          false,
          input === undefined ? undefined : JSON.stringify(input),
          environment,
        )
        .result();
    }
    const inspected = await command("inspect");
    expect(inspected.code, inspected.stderr).toBe(0);
    const inventory = JSON.parse(inspected.stdout);
    const tool = inventory.tools[0];
    const input = {
      revision: inventory.revision,
      definitionFingerprint: tool.fingerprint,
      observationRevision: tool.observationRevision,
      selected: true,
      blocked: false,
    };
    const selected = await command("set", input);
    expect(selected.code, selected.stderr).toBe(0);
    const stale = await command("set", input);
    expect(stale.code).toBe(1);
    expect(JSON.parse(stale.stderr).error).toMatchObject({
      code: "TOOL_POLICY_CHANGED",
      message: expect.stringContaining("Refresh"),
    });
    const classified = await command("classify", {
      definitionFingerprint: tool.fingerprint,
      observationRevision: tool.observationRevision,
      classification: "read-only",
      classificationRevision: tool.classificationRevision,
    });
    expect(classified.code, classified.stderr).toBe(0);
    const staleClassification = await command("classify", {
      definitionFingerprint: tool.fingerprint,
      observationRevision: tool.observationRevision,
      classificationRevision: tool.classificationRevision,
      classification: "mutating",
    });
    expect(staleClassification.code).toBe(1);
    expect(JSON.parse(staleClassification.stderr).error).toMatchObject({
      code: "TOOL_POLICY_CHANGED",
      message: expect.stringContaining("Refresh"),
    });
    for (const mode of ["selected", "read-only", "all"]) {
      const current = await h.request(`access-groups/${h.group.id}`);
      const result = await installation
        .launch(
          [
            "access-group",
            "grant",
            "--url",
            installation.url,
            "--id",
            h.group.id,
            "--connection-id",
            h.work.id,
            "--input-stdin",
            "--json",
          ],
          false,
          JSON.stringify({ revision: current.body.revision, mode }),
          environment,
        )
        .result();
      expect(result.code, result.stderr).toBe(0);
      const allowed = await h.call();
      expect(allowed.result).toBeDefined();
    }
    const latest = await command("inspect");
    const latestInventory = JSON.parse(latest.stdout);
    const blocked = await command("set", {
      ...input,
      revision: latestInventory.revision,
      blocked: true,
    });
    expect(blocked.code, blocked.stderr).toBe(0);
    expect(JSON.parse(blocked.stdout).tools[0].effective.reason).toBe(
      "blocked",
    );
    const denied = await h.call();
    expect(denied.error?.data.code).toBe("TOOL_UNAVAILABLE");
    expect(h.upstream.sideEffects()).toBe(3);
    expect(selected.stdout + stale.stderr + classified.stdout).not.toContain(
      credential.token,
    );
  } finally {
    await h.close();
  }
});

test("search applies a mode change acknowledged during held discovery", async ({
  installation,
  page,
}) => {
  const h = await policyHarness(installation, page);
  try {
    h.upstream.controls.holdList = true;
    const before = h.upstream.calls.filter(
      (call) => call.method === "tools/list",
    ).length;
    const pending = h.search();
    await expect
      .poll(() => {
        return h.upstream.calls.filter((call) => call.method === "tools/list")
          .length;
      })
      .toBe(before + 1);
    const changed = await h.mode("selected");
    expect(changed.status).toBe(200);
    h.upstream.controls.holdList = false;
    h.upstream.release();
    const searched = await pending;
    expect(
      externalSearchItems(searched.result.structuredContent.items),
    ).toEqual([]);
    expect(h.upstream.sideEffects()).toBe(0);
  } finally {
    h.upstream.release();
    await h.close();
  }
});

test("dashboard edits effective policies and retains failed stale form input", async ({
  installation,
  page,
}, testInfo) => {
  const h = await policyHarness(installation, page);
  try {
    await page.setViewportSize({ width: 1280, height: 1000 });
    await openOwnerPolicyGroup(page, installation.url);
    await page
      .getByRole("link", { name: "Manage Work tools", exact: true })
      .click();
    const screen = page.getByRole("main").last();
    await expect(
      screen.getByRole("heading", { name: "Tool permissions", exact: true }),
    ).toBeVisible();
    const row = page.getByRole("row", { name: "search", exact: true });
    await expect(
      row.getByText("Allowed by All tools", { exact: true }),
    ).toBeVisible();
    await expect(row.getByText("Unreviewed", { exact: true })).toBeVisible();
    await expect(
      row.getByRole("checkbox", { name: "Include search", exact: true }),
    ).toHaveCount(0);
    await page
      .getByRole("radio", { name: "Selected tools", exact: true })
      .click();
    await page
      .getByRole("checkbox", { name: "Include search", exact: true })
      .check();
    // Both changes are staged together, without an intermediate All-tools grant.
    await expect(
      row.getByText("Allowed by All tools", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Save changes", exact: true })
      .click();
    await expect(
      row.getByText("Selected for this group", { exact: true }),
    ).toBeVisible();
    await row.getByRole("link", { name: "Review search", exact: true }).click();
    const review = page.getByRole("region", { name: "search", exact: true });
    await expect(
      page.getByText(
        "Review what this tool can do. This classification applies to this Connection across all Access Groups.",
        { exact: true },
      ),
    ).toBeVisible();
    await review.getByLabel("Reviewed effect", { exact: true }).click();
    await page.getByRole("option", { name: "Read-only", exact: true }).click();
    await review
      .getByRole("button", { name: "Save classification", exact: true })
      .click();
    await expect(
      review.getByText("Read-only", { exact: true }).first(),
    ).toBeVisible();
    await page
      .getByRole("link", { name: "Back to group permissions", exact: false })
      .click();
    await expect(row.getByText("Read-only", { exact: true })).toBeVisible();
    await row.getByLabel("Group rule for search", { exact: true }).click();
    await page.getByRole("option", { name: "Block", exact: true }).click();
    expect((await h.mode("all")).status).toBe(200);
    await page
      .getByRole("button", { name: "Save changes", exact: true })
      .click();
    await expect(screen.getByRole("alert")).toContainText("Refresh");
    await expect(
      row.getByLabel("Group rule for search", { exact: true }),
    ).toContainText("Block");
    await expect(
      row.getByRole("checkbox", { name: "Include search", exact: true }),
    ).toBeChecked();
    await page.evaluate(() =>
      window.dispatchEvent(new Event("visibilitychange")),
    );
    await expect(
      row.getByText("Allowed by All tools", { exact: true }),
    ).toBeVisible();
    await expect(screen.getByRole("alert")).toContainText("Refresh");
    await expect(
      row.getByLabel("Group rule for search", { exact: true }),
    ).toContainText("Block");
    await expect(
      row.getByRole("checkbox", { name: "Include search", exact: true }),
    ).toBeChecked();
    await page
      .getByRole("button", { name: "Save changes", exact: true })
      .click();
    await expect(screen.getByRole("alert")).toContainText("Refresh");
    expect((await policyControls(h).inventory()).tools[0].blocked).toBe(false);
    await page
      .getByRole("button", {
        name: "Refresh definitions and policy",
        exact: true,
      })
      .click();
    await expect(
      row.getByLabel("Group rule for search", { exact: true }),
    ).toContainText("Use group rule");
    await expect(
      row.getByRole("checkbox", { name: "Include search", exact: true }),
    ).toHaveCount(0);
    await row.getByLabel("Group rule for search", { exact: true }).click();
    await page.getByRole("option", { name: "Block", exact: true }).click();
    await page
      .getByRole("button", { name: "Save changes", exact: true })
      .click();
    await expect(
      row.getByText("Blocked for this group", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("heading", { name: "Tool permissions", exact: true })
      .scrollIntoViewIfNeeded();
    await page.screenshot({
      path: testInfo.outputPath("tool-policy-desktop.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(screen).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath("tool-policy-mobile.png"),
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    const denied = await h.call();
    expect(denied.error?.data.code).toBe("TOOL_UNAVAILABLE");
    expect(h.upstream.sideEffects()).toBe(0);
  } finally {
    await h.close();
  }
});

for (const policyChange of [
  "restored",
  "block",
  "mode",
  "classification",
  "classification-restored",
]) {
  test(`final DNS ${policyChange} ordering denies stale or disallowed preparation`, async ({
    installation,
    page,
  }) => {
    const h = await policyHarness(installation, page);
    const loader = join(installation.directory, "policy-dns.mjs");
    const counter = join(installation.directory, "policy-dns-count");
    const hold = join(installation.directory, "policy-dns-hold");
    try {
      const edited = await h.request(`connections/${h.work.id}`, "PATCH", {
        revision: h.work.revision,
        name: "Work",
        providerName: "Memories",
        endpoint: h.upstream.endpoint.replace(
          "127.0.0.1",
          "patchbay-policy.test",
        ),
        network: "internal",
        allowPlaintextCredentials: true,
        protocolVersion: "2026-07-28",
        credential: { type: "bearer", secret: "Work-policy-credential-canary" },
      });
      expect(edited.status).toBe(200);
      await h.server.stop();
      await writeFile(counter, "0");
      await writeFile(
        loader,
        `import dns from "node:dns/promises";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { setTimeout } from "node:timers/promises";
const original = dns.lookup;
dns.lookup = async (hostname, options) => {
  if (hostname !== "patchbay-policy.test") { return original(hostname, options); }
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
      await expectManagementSuccess(
        h.request(`connections/${h.work.id}/probe`, "POST"),
      );
      const path = `access-groups/${h.group.id}/grants/${h.work.id}/tools`;
      if (policyChange.startsWith("classification")) {
        await policyControls(h).classify("read-only");
        await expectManagementSuccess(h.mode("read-only"));
      }
      const inventory = await h.request(path);
      const tool = inventory.body.tools[0];
      const target = {
        toolId: tool.id,
        definitionFingerprint: tool.fingerprint,
      };
      await writeFile(counter, "0");
      await writeFile(hold, "hold final DNS");
      const pending = h.call(target);
      await expect
        .poll(async () => {
          const count = await readFile(counter, "utf8");
          return Number(count);
        })
        .toBe(4);
      const input = {
        definitionFingerprint: tool.fingerprint,
        observationRevision: tool.observationRevision,
      };
      if (policyChange.startsWith("classification")) {
        await policyControls(h).classify("mutating");
        if (policyChange === "classification-restored") {
          await policyControls(h).classify("read-only");
        }
      } else if (policyChange === "mode") {
        await expectManagementSuccess(h.mode("selected"));
      } else {
        const blocked = await h.request(`${path}/${tool.id}`, "PUT", {
          ...input,
          revision: inventory.body.revision,
          blocked: true,
        });
        expect(blocked.status).toBe(200);
        if (policyChange === "restored") {
          const unblocked = await h.request(`${path}/${tool.id}`, "PUT", {
            ...input,
            revision: blocked.body.revision,
            blocked: false,
          });
          expect(unblocked.status).toBe(200);
        }
      }
      await unlink(hold);
      const denied = await pending;
      expect(denied.error?.data.code).toBe(
        policyChange.endsWith("restored")
          ? "TOOL_DEFINITION_CHANGED"
          : "TOOL_UNAVAILABLE",
      );
      expect(h.upstream.sideEffects()).toBe(0);
      const fresh = await h.call(target);
      if (policyChange.endsWith("restored")) {
        expect(fresh.result).toBeDefined();
        expect(h.upstream.sideEffects()).toBe(1);
      } else {
        expect(fresh.error?.data.code).toBe("TOOL_UNAVAILABLE");
        expect(h.upstream.sideEffects()).toBe(0);
      }
    } finally {
      await rm(hold, { force: true });
      await h.close();
    }
  });
}

for (const [mode, label] of [
  ["selected", "Selected tools"],
  ["read-only", "Read-only"],
]) {
  test(`consumer consent accurately previews ${mode} without foreign inventory`, async ({
    installation,
    page,
  }) => {
    const h = await policyHarness(installation, page);
    try {
      const privateConnection = await h.request("connections", "POST", {
        name: "Private",
        providerName: "Memories",
        endpoint: h.upstream.endpoint,
        network: "internal",
        allowPlaintextCredentials: false,
        protocolVersion: "2026-07-28",
        credential: { type: "none" },
      });
      expect(privateConnection.status).toBe(200);
      await expectManagementSuccess(h.mode(mode ?? "selected"));
      const authorization = h.client.authorization(h.group.resource);
      await page.goto(authorization.url);
      const permissions = page.getByRole("region", {
        name: "Current permissions",
      });
      await expect(permissions).toContainText(`Work · ${label}`);
      await expect(permissions).not.toContainText("Private");
      await expect(permissions).not.toContainText("All tools");
      await expect(
        page.getByText(
          "The Owner can add or remove Connections and tools later",
          { exact: false },
        ),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "Cancel authorization", exact: true })
        .click();
      expect(h.upstream.sideEffects()).toBe(0);
    } finally {
      await h.close();
    }
  });
}

function policyControls(
  h: Awaited<ReturnType<typeof policyHarness>>,
  groupId = h.group.id,
  connectionId = h.work.id,
) {
  const path = `access-groups/${groupId}/grants/${connectionId}/tools`;
  async function inventory() {
    const result = await h.request(path);
    expect(result.status).toBe(200);
    return result.body;
  }
  async function currentTool(toolId: string) {
    const current = await inventory();
    const tool = current.tools.find(
      (tool: { id: string }) => tool.id === toolId,
    );
    expect(tool).toBeDefined();
    return { current, tool };
  }
  return {
    inventory,
    async write(
      change: { selected?: boolean; blocked?: boolean },
      toolId = h.item.toolId,
    ) {
      const { current, tool } = await currentTool(toolId);
      const result = await h.request(`${path}/${toolId}`, "PUT", {
        ...change,
        revision: current.revision,
        definitionFingerprint: tool.fingerprint,
        observationRevision: tool.observationRevision,
      });
      expect(result.status).toBe(200);
      return result.body;
    },
    async classify(classification: string, toolId = h.item.toolId) {
      const { tool } = await currentTool(toolId);
      const result = await h.request(
        `connections/${connectionId}/tools/${toolId}/classification`,
        "PUT",
        {
          classification,
          classificationRevision: tool.classificationRevision,
          definitionFingerprint: tool.fingerprint,
          observationRevision: tool.observationRevision,
        },
      );
      expect(result.status).toBe(200);
      return result.body;
    },
  };
}

test("new tools follow each mode and classification does not select a tool", async ({
  installation,
  page,
}) => {
  const h = await policyHarness(installation, page);
  try {
    const controls = policyControls(h);
    h.upstream.controls.tools = [
      {
        name: "export",
        annotations: { readOnlyHint: true, idempotentHint: true },
        inputSchema: { type: "object" },
      },
    ];
    const found = await h.search(h.work.id);
    const item = found.result.structuredContent.items[0];
    const all = await h.call(item, {});
    expect(all.result).toBeDefined();
    await expectManagementSuccess(h.mode("selected"));
    const deniedSelected = await h.call(item, {
      wrong: "schema-detail-canary",
    });
    expect(deniedSelected.error?.data.code).toBe("TOOL_UNAVAILABLE");
    await expectManagementSuccess(h.mode("read-only"));
    const deniedReadOnly = await h.call(item, {});
    expect(deniedReadOnly.error?.data.code).toBe("TOOL_UNAVAILABLE");
    expect(h.upstream.sideEffects()).toBe(1);
    await controls.classify("read-only", item.toolId);
    const read = await h.call(item, {});
    expect(read.result).toBeDefined();
    await expectManagementSuccess(h.mode("selected"));
    const stillUnselected = await h.call(item, {});
    expect(stillUnselected.error?.data.code).toBe("TOOL_UNAVAILABLE");
    await controls.write({ selected: true }, item.toolId);
    const selected = await h.call(item, {});
    expect(selected.result).toBeDefined();
    await controls.write({ blocked: true }, item.toolId);
    for (const mode of ["all", "selected", "read-only"]) {
      await expectManagementSuccess(h.mode(mode));
      const before = h.upstream.calls.length;
      const blocked = await h.call(item, {});
      expect(blocked.error?.data.code).toBe("TOOL_UNAVAILABLE");
      expect(h.upstream.calls).toHaveLength(before);
    }
    expect(h.upstream.sideEffects()).toBe(3);
    expect(
      h.upstream.calls
        .filter((call) => call.method === "tools/call")
        .map((call) => call.toolName),
    ).toEqual(["export", "export", "export"]);
  } finally {
    await h.close();
  }
});

test("renamed and ambiguous keys cannot inherit approval or hide valid siblings", async ({
  installation,
  page,
}) => {
  const h = await policyHarness(installation, page);
  try {
    const controls = policyControls(h);
    await controls.write({ selected: true, blocked: true });
    await controls.classify("read-only");
    h.upstream.controls.tools = [
      { name: "renamed_search", inputSchema: { type: "object" } },
      { name: "send", inputSchema: { type: "object" } },
      { name: "search", inputSchema: { type: "object" } },
      {
        name: "search",
        description: "Ambiguous duplicate",
        inputSchema: { type: "object" },
      },
    ];
    const searched = await h.search();
    const items = searched.result.structuredContent.items;
    expect(
      externalSearchItems(items)
        .map((item) => item.toolName)
        .sort(),
    ).toEqual(["renamed_search", "send"]);
    const renamed = items.find(
      (item: { toolName: string }) => item.toolName === "renamed_search",
    );
    expect(renamed.toolId).not.toBe(h.item.toolId);
    const old = await h.call();
    expect(old.error?.data.code).toBe("TOOL_UNAVAILABLE");
    await expectManagementSuccess(h.mode("selected"));
    const unselected = await h.call(renamed, {});
    expect(unselected.error?.data.code).toBe("TOOL_UNAVAILABLE");
    await expectManagementSuccess(h.mode("read-only"));
    const unknown = await h.call(renamed, {});
    expect(unknown.error?.data.code).toBe("TOOL_UNAVAILABLE");
    await expectManagementSuccess(h.mode("all"));
    const sibling = items.find(
      (item: { toolName: string }) => item.toolName === "send",
    );
    const permitted = await h.call(sibling, {});
    expect(permitted.result).toBeDefined();
    const inventory = await controls.inventory();
    const blocked = inventory.tools.find(
      (tool: { id: string }) => tool.id === h.item.toolId,
    );
    expect(blocked.blocked).toBe(true);
    expect(blocked.selection.state).toBe("invalidated");
    expect(h.upstream.sideEffects()).toBe(1);
    expect(
      h.upstream.calls.filter((call) => call.method === "tools/call")[0]
        ?.toolName,
    ).toBe("send");
  } finally {
    await h.close();
  }
});

test("saved modes, approvals, classification and blocks survive rename and restart", async ({
  installation,
  page,
}) => {
  const h = await policyHarness(installation, page);
  try {
    const controls = policyControls(h);
    await controls.write({ selected: true, blocked: true });
    await controls.classify("read-only");
    await expectManagementSuccess(h.mode("read-only"));
    const renamed = await h.request(`connections/${h.work.id}`, "PATCH", {
      revision: h.work.revision,
      name: "Work renamed",
      providerName: "Memories",
      endpoint: h.upstream.endpoint,
      network: "internal",
      allowPlaintextCredentials: true,
      protocolVersion: "2026-07-28",
      credential: { type: "bearer" },
    });
    expect(renamed.status).toBe(200);
    await h.server.stop();
    const restarted = h.serve();
    await restarted.ready();
    const inventory = await controls.inventory();
    expect(inventory.mode).toBe("read-only");
    expect(inventory.connection.name).toBe("Work renamed");
    expect(inventory.tools[0]).toMatchObject({
      id: h.item.toolId,
      fingerprint: h.item.definitionFingerprint,
      blocked: true,
      selection: { state: "current" },
      classification: {
        value: "read-only",
        provenance: "owner",
        saved: { state: "current" },
      },
    });
    const denied = await h.call();
    expect(denied.error?.data.code).toBe("TOOL_UNAVAILABLE");
    await controls.write({ blocked: false });
    for (const mode of ["read-only", "selected", "all"]) {
      await expectManagementSuccess(h.mode(mode));
      const permitted = await h.call();
      expect(permitted.result).toBeDefined();
    }
    expect(h.upstream.sideEffects()).toBe(3);
    expect(
      h.upstream.calls
        .filter((call) => call.method === "tools/call")
        .map((call) => call.authorization),
    ).toEqual(Array(3).fill("Bearer Work-policy-credential-canary"));
  } finally {
    await h.close();
  }
});

test("classification is shared only for the exact Connection while group approvals and blocks stay independent", async ({
  installation,
  page,
}) => {
  const h = await policyHarness(installation, page);
  const privateUpstream = await upstreamFixture();
  try {
    const controls = policyControls(h);
    await controls.classify("read-only");
    await expectManagementSuccess(h.mode("read-only"));
    const otherGroup = await h.createGroup("Other clients");
    const otherTokens = await h.client.enroll(
      page,
      otherGroup.resource,
      otherGroup.password,
    );
    const otherCall = () => {
      return rpc(
        otherGroup.resource,
        otherTokens.access_token,
        "patchbay.call",
        {
          connectionId: h.work.id,
          toolId: h.item.toolId,
          definitionFingerprint: h.item.definitionFingerprint,
          arguments: { query: "invoice" },
        },
      );
    };
    const ungranted = await otherCall();
    expect(ungranted.error?.data.code).toBe("TOOL_UNAVAILABLE");
    await expectManagementSuccess(
      h.request(`access-groups/${otherGroup.id}/grants/${h.work.id}`, "PUT", {
        revision: otherGroup.revision,
        mode: "selected",
      }),
    );
    const unselected = await otherCall();
    expect(unselected.error?.data.code).toBe("TOOL_UNAVAILABLE");
    const other = policyControls(h, otherGroup.id);
    await other.write({ selected: true });
    await controls.write({ blocked: true });
    const ownDenied = await h.call();
    expect(ownDenied.error?.data.code).toBe("TOOL_UNAVAILABLE");
    const otherAllowed = await otherCall();
    expect(otherAllowed.result).toBeDefined();
    const created = await h.request("connections", "POST", {
      name: "Private",
      providerName: "Memories",
      endpoint: privateUpstream.endpoint,
      network: "internal",
      allowPlaintextCredentials: true,
      protocolVersion: "2026-07-28",
      credential: {
        type: "bearer",
        secret: "Private-policy-credential-canary",
      },
    });
    expect(created.status).toBe(200);
    const privateConnection = created.body;
    await expectManagementSuccess(
      h.request(`connections/${privateConnection.id}/probe`, "POST"),
    );
    const currentGroup = await h.request(`access-groups/${h.group.id}`);
    await expectManagementSuccess(
      h.request(
        `access-groups/${h.group.id}/grants/${privateConnection.id}`,
        "PUT",
        { revision: currentGroup.body.revision, mode: "read-only" },
      ),
    );
    const privatePolicy = policyControls(h, h.group.id, privateConnection.id);
    const privateInventory = await privatePolicy.inventory();
    const privateTool = privateInventory.tools[0];
    expect(privateTool.classification.value).toBe("unknown");
    const privateCall = () => {
      return rpc(h.group.resource, h.tokens.access_token, "patchbay.call", {
        connectionId: privateConnection.id,
        toolId: privateTool.id,
        definitionFingerprint: privateTool.fingerprint,
        arguments: { query: "private" },
      });
    };
    const privateDenied = await privateCall();
    expect(privateDenied.error?.data.code).toBe("TOOL_UNAVAILABLE");
    expect(privateUpstream.sideEffects()).toBe(0);
    await privatePolicy.classify("read-only", privateTool.id);
    const privateAllowed = await privateCall();
    expect(privateAllowed.result).toBeDefined();
    expect(
      h.upstream.calls.filter((call) => call.method === "tools/call"),
    ).toMatchObject([
      { authorization: "Bearer Work-policy-credential-canary" },
    ]);
    expect(
      privateUpstream.calls.filter((call) => call.method === "tools/call"),
    ).toMatchObject([
      { authorization: "Bearer Private-policy-credential-canary" },
    ]);
  } finally {
    await privateUpstream.close();
    await h.close();
  }
});

for (const change of ["block", "mode", "classification"] as const) {
  test(`${change} acknowledged during held discovery denies every later handoff`, async ({
    installation,
    page,
  }) => {
    const h = await policyHarness(installation, page);
    try {
      const controls = policyControls(h);
      if (change === "classification") {
        await controls.classify("read-only");
        await expectManagementSuccess(h.mode("read-only"));
      }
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
      if (change === "block") {
        await controls.write({ blocked: true });
      } else if (change === "mode") {
        await expectManagementSuccess(h.mode("selected"));
      } else {
        await controls.classify("mutating");
      }
      h.upstream.controls.holdList = false;
      h.upstream.release();
      const denied = await pending;
      expect(denied.error?.data.code).toBe("TOOL_UNAVAILABLE");
      const traffic = h.upstream.calls.length;
      const later = await h.call();
      expect(later.error?.data.code).toBe("TOOL_UNAVAILABLE");
      expect(h.upstream.calls).toHaveLength(traffic);
      expect(h.upstream.sideEffects()).toBe(0);
    } finally {
      h.upstream.release();
      await h.close();
    }
  });

  test(`dispatch-first completion survives a later ${change} and later calls are denied`, async ({
    installation,
    page,
  }) => {
    const h = await policyHarness(installation, page);
    try {
      const controls = policyControls(h);
      if (change === "classification") {
        await controls.classify("read-only");
        await expectManagementSuccess(h.mode("read-only"));
      }
      h.upstream.controls.callMode = "hold";
      const pending = h.call();
      await expect.poll(() => h.upstream.sideEffects()).toBe(1);
      if (change === "block") {
        await controls.write({ blocked: true });
      } else if (change === "mode") {
        await expectManagementSuccess(h.mode("selected"));
      } else {
        await controls.classify("unknown");
      }
      h.upstream.release();
      const completed = await pending;
      expect(completed.result.content).toEqual([
        { type: "text", text: "Selected account result" },
      ]);
      const later = await h.call();
      expect(later.error?.data.code).toBe("TOOL_UNAVAILABLE");
      expect(h.upstream.sideEffects()).toBe(1);
    } finally {
      h.upstream.release();
      await h.close();
    }
  });
}

test("invalidated approvals and block tombstones survive restart and identical reappearance", async ({
  installation,
  page,
}) => {
  const h = await policyHarness(installation, page);
  try {
    const controls = policyControls(h);
    await controls.write({ selected: true, blocked: true });
    await controls.classify("read-only");
    h.upstream.controls.tools = [];
    await expectManagementSuccess(
      h.request(`connections/${h.work.id}/probe`, "POST"),
    );
    await h.server.stop();
    const server = h.serve();
    await server.ready();
    let inventory = await controls.inventory();
    expect(inventory.tools[0]).toMatchObject({
      id: h.item.toolId,
      available: false,
      blocked: true,
      selection: { state: "invalidated" },
      classification: { value: "unknown", saved: { state: "invalidated" } },
    });
    delete h.upstream.controls.tools;
    await expectManagementSuccess(
      h.request(`connections/${h.work.id}/probe`, "POST"),
    );
    inventory = await controls.inventory();
    expect(inventory.tools[0]).toMatchObject({
      id: h.item.toolId,
      fingerprint: h.item.definitionFingerprint,
      blocked: true,
      selection: { state: "invalidated" },
      classification: { value: "unknown", saved: { state: "invalidated" } },
    });
    await controls.write({ blocked: false });
    for (const mode of ["selected", "read-only"]) {
      await expectManagementSuccess(h.mode(mode));
      const denied = await h.call();
      expect(denied.error?.data.code).toBe("TOOL_UNAVAILABLE");
    }
    expect(h.upstream.sideEffects()).toBe(0);
  } finally {
    await h.close();
  }
});

test("consumer and enrollment credentials cannot inspect or change Owner tool policies", async ({
  installation,
  page,
}) => {
  const h = await policyHarness(installation, page);
  try {
    const inventory = await policyControls(h).inventory();
    const tool = inventory.tools[0];
    const path = `access-groups/${h.group.id}/grants/${h.work.id}/tools`;
    const definition = {
      definitionFingerprint: tool.fingerprint,
      observationRevision: tool.observationRevision,
    };
    for (const credential of [
      undefined,
      h.tokens.access_token,
      h.group.password,
    ]) {
      const headers = {
        Origin: installation.url,
        "X-Patchbay-Request": "1",
        "Content-Type": "application/json",
        ...(credential ? { Authorization: `Bearer ${credential}` } : {}),
      };
      for (const [target, method, input] of [
        [path, "GET", undefined],
        [
          `${path}/${tool.id}`,
          "PUT",
          { ...definition, revision: inventory.revision, blocked: true },
        ],
        [
          `connections/${h.work.id}/tools/${tool.id}/classification`,
          "PUT",
          {
            ...definition,
            classificationRevision: tool.classificationRevision,
            classification: "read-only",
          },
        ],
      ] as const) {
        const response = await fetch(
          `${installation.url}/api/management/v1/${target}`,
          {
            method,
            headers,
            ...(input === undefined ? {} : { body: JSON.stringify(input) }),
          },
        );
        expect(response.status).toBe(401);
        const body = await response.text();
        expect(body).not.toContain(tool.fingerprint);
        expect(body).not.toContain("Work-policy-credential-canary");
      }
    }
    const unchanged = await policyControls(h).inventory();
    expect(unchanged.tools[0]).toMatchObject({
      blocked: false,
      classification: { value: "unknown" },
    });
    expect(h.upstream.sideEffects()).toBe(0);
  } finally {
    await h.close();
  }
});

for (const [mode, label] of [
  ["selected", "Selected tools"],
  ["read-only", "Read-only"],
] as const) {
  test(`dashboard grants ${mode} directly to an existing client without All tools exposure`, async ({
    installation,
    page,
  }) => {
    const h = await policyHarness(installation, page);
    try {
      const created = await h.request("connections", "POST", {
        name: "Private",
        providerName: "Memories",
        endpoint: h.upstream.endpoint,
        network: "internal",
        allowPlaintextCredentials: true,
        protocolVersion: "2026-07-28",
        credential: {
          type: "bearer",
          secret: "Private-policy-credential-canary",
        },
      });
      expect(created.status).toBe(200);
      const probed = await h.request(
        `connections/${created.body.id}/probe`,
        "POST",
      );
      expect(probed.status).toBe(200);
      const target = probed.body.tools[0];
      await openOwnerPolicyGroup(page, installation.url);
      await page
        .getByRole("button", { name: "Connect app", exact: true })
        .click();
      await page.getByLabel("Add a connection", { exact: true }).click();
      await page
        .getByRole("option", { name: "Private · Memories", exact: true })
        .click();
      await page.getByRole("radio", { name: label, exact: true }).click();
      const submitted = page.waitForRequest((request) => {
        return (
          request.url().includes("/_serverFn/") && request.method() === "POST"
        );
      });
      await page
        .getByRole("button", { name: `Grant ${label}`, exact: true })
        .click();
      const request = await submitted;
      expect(request.postData()).toContain(mode);
      await expect(
        page.getByRole("link", { name: "Manage Private tools", exact: true }),
      ).toBeVisible();
      const saved = await h.request(`access-groups/${h.group.id}`);
      expect(
        saved.body.grants.find((grant: { connectionId: string }) => {
          return grant.connectionId === created.body.id;
        }).mode,
      ).toBe(mode);
      const denied = await rpc(
        h.group.resource,
        h.tokens.access_token,
        "patchbay.call",
        {
          connectionId: created.body.id,
          toolId: target.id,
          definitionFingerprint: target.fingerprint,
          arguments: { query: "private" },
        },
      );
      expect(denied.error?.data.code).toBe("TOOL_UNAVAILABLE");
      expect(h.upstream.sideEffects()).toBe(0);
    } finally {
      await h.close();
    }
  });
}

test("background refresh retains a failed access mode and its stale revision", async ({
  installation,
  page,
}) => {
  const h = await policyHarness(installation, page);
  try {
    await openOwnerPolicyGroup(page, installation.url);
    await page
      .getByRole("link", { name: "Manage Work tools", exact: true })
      .click();
    const screen = page.getByRole("main").last();
    await page.getByRole("radio", { name: "Read-only", exact: true }).click();
    expect((await h.mode("selected")).status).toBe(200);
    await screen
      .getByRole("button", { name: "Save changes", exact: true })
      .click();
    await expect(screen.getByRole("alert")).toContainText("Refresh");
    await page.evaluate(() =>
      window.dispatchEvent(new Event("visibilitychange")),
    );
    await expect(
      screen.getByText("Not selected for this group", { exact: true }),
    ).toBeVisible();
    await expect(
      screen.getByRole("radio", { name: "Read-only", exact: true }),
    ).toBeChecked();
    await expect(screen.getByRole("alert")).toContainText("Refresh");
    await screen
      .getByRole("button", { name: "Save changes", exact: true })
      .click();
    await expect(screen.getByRole("alert")).toContainText("Refresh");
    expect((await policyControls(h).inventory()).mode).toBe("selected");
    expect((await h.call()).error?.data.code).toBe("TOOL_UNAVAILABLE");
    expect(h.upstream.sideEffects()).toBe(0);
    await screen
      .getByRole("button", {
        name: "Refresh definitions and policy",
        exact: true,
      })
      .click();
    await expect(
      page.getByRole("radio", { name: "Selected tools", exact: true }),
    ).toBeChecked();
    await expect(screen.getByRole("alert")).toHaveCount(0);
  } finally {
    await h.close();
  }
});

test("same-definition classification writes reject stale Owner forms and retain failed input across refresh", async ({
  installation,
  page,
}) => {
  const h = await policyHarness(installation, page);
  try {
    expect((await h.mode("read-only")).status).toBe(200);
    await openOwnerPolicyGroup(page, installation.url);
    await page
      .getByRole("link", { name: "Manage Work tools", exact: true })
      .click();
    await page
      .getByRole("link", { name: "Review search", exact: true })
      .click();
    const tool = page.getByRole("region", { name: "search", exact: true });
    await tool.getByLabel("Reviewed effect", { exact: true }).click();
    await page.getByRole("option", { name: "Read-only", exact: true }).click();
    const controls = policyControls(h);
    await controls.classify("mutating");
    await tool
      .getByRole("button", { name: "Save classification", exact: true })
      .click();
    await expect(tool.getByRole("alert")).toContainText(/refresh/i);
    await expect(
      tool.getByLabel("Reviewed effect", { exact: true }),
    ).toContainText("Read-only");
    await page.evaluate(() =>
      window.dispatchEvent(new Event("visibilitychange")),
    );
    await expect(
      tool.getByText("Writes / changes data", { exact: true }).first(),
    ).toBeVisible();
    await expect(tool.getByRole("alert")).toContainText(/refresh/i);
    await expect(
      tool.getByLabel("Reviewed effect", { exact: true }),
    ).toContainText("Read-only");
    await tool
      .getByRole("button", { name: "Save classification", exact: true })
      .click();
    await expect(tool.getByRole("alert")).toContainText(/refresh/i);
    expect((await controls.inventory()).tools[0].classification.value).toBe(
      "mutating",
    );
    expect((await h.call()).error?.data.code).toBe("TOOL_UNAVAILABLE");
    expect(h.upstream.sideEffects()).toBe(0);
    await page
      .getByRole("button", { name: "Refresh definition", exact: true })
      .click();
    await expect(
      tool.getByLabel("Reviewed effect", { exact: true }),
    ).toContainText("Writes / changes data");
    await tool.getByLabel("Reviewed effect", { exact: true }).click();
    await page.getByRole("option", { name: "Read-only", exact: true }).click();
    await tool
      .getByRole("button", { name: "Save classification", exact: true })
      .click();
    await expect
      .poll(
        async () => (await controls.inventory()).tools[0].classification.value,
      )
      .toBe("read-only");
    expect((await h.call()).result).toBeDefined();
    expect(h.upstream.sideEffects()).toBe(1);
  } finally {
    await h.close();
  }
});

test("background refresh retains a failed initial restricted grant and its stale revision", async ({
  installation,
  page,
}) => {
  const h = await policyHarness(installation, page);
  try {
    const created = await h.request("connections", "POST", {
      name: "Private",
      providerName: "Memories",
      endpoint: h.upstream.endpoint,
      network: "internal",
      allowPlaintextCredentials: true,
      protocolVersion: "2026-07-28",
      credential: {
        type: "bearer",
        secret: "Private-policy-credential-canary",
      },
    });
    expect(created.status).toBe(200);
    await openOwnerPolicyGroup(page, installation.url);
    await page
      .getByRole("button", { name: "Connect app", exact: true })
      .click();
    await page.getByLabel("Add a connection", { exact: true }).click();
    await page
      .getByRole("option", { name: "Private · Memories", exact: true })
      .click();
    await page.getByRole("radio", { name: "Read-only", exact: true }).click();
    const changed = await h.mode("selected");
    expect(changed.status).toBe(200);
    await page
      .getByRole("button", { name: "Grant Read-only", exact: true })
      .click();
    await expect(page.getByRole("alert")).toContainText("Refresh");
    await page.evaluate(() => {
      window.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(
      page
        .getByRole("region", { name: "Connection grants", exact: true })
        .getByText("Selected tools", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("radio", { name: "Read-only", exact: true }),
    ).toBeChecked();
    await expect(
      page.getByLabel("Add a connection", { exact: true }),
    ).toContainText("Private");
    await expect(page.getByRole("alert")).toContainText("Refresh");
    await page
      .getByRole("button", { name: "Connect app", exact: true })
      .click();
    await expect(
      page.getByRole("radio", { name: "Read-only", exact: true }),
    ).toBeHidden();
    await page
      .getByRole("button", { name: "Connect app", exact: true })
      .click();
    await expect(
      page.getByRole("radio", { name: "Read-only", exact: true }),
    ).toBeChecked();
    await page
      .getByRole("button", { name: "Grant Read-only", exact: true })
      .click();
    await expect(page.getByRole("alert")).toContainText("Refresh");
    const current = await h.request(`access-groups/${h.group.id}`);
    expect(current.body.grants).toHaveLength(1);
    const grantedElsewhere = await h.request(
      `access-groups/${h.group.id}/grants/${created.body.id}`,
      "PUT",
      {
        revision: current.body.revision,
        mode: "selected",
      },
    );
    expect(grantedElsewhere.status).toBe(200);
    await page.evaluate(() => {
      window.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(
      page.getByRole("link", { name: "Manage Private tools", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("radio", { name: "Read-only", exact: true }),
    ).toBeChecked();
    await expect(
      page.getByLabel("Add a connection", { exact: true }),
    ).toContainText("Private");
    await expect(page.getByRole("alert")).toContainText("Refresh");
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(
      page.getByText("This group has access to all your connections.", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.getByLabel("Access mode", { exact: true })).toHaveCount(
      0,
    );
    expect(h.upstream.sideEffects()).toBe(0);
  } finally {
    await h.close();
  }
});

function compactTool(name: string) {
  return {
    name,
    description: `Controlled ${name} tool`,
    inputSchema: { type: "object", properties: {} },
  };
}

test("atomic policy saves reject stale, duplicate and foreign edits without applying any row or mode", async ({
  installation,
  page,
}) => {
  const h = await policyHarness(installation, page);
  try {
    h.upstream.controls.tools = [compactTool("read-a"), compactTool("write-b")];
    expect(
      (await h.request(`connections/${h.work.id}/probe`, "POST")).status,
    ).toBe(200);
    const controls = policyControls(h);
    const current: PolicyInventory = await controls.inventory();
    const changes = current.tools
      .filter((tool) => tool.available)
      .map((tool) => {
        return {
          toolId: tool.id,
          definitionFingerprint: tool.fingerprint,
          observationRevision: tool.observationRevision,
          selected: true,
        };
      });
    const [readTool, writeTool] = changes;
    if (!readTool || !writeTool) {
      throw new Error("Expected two available fixture tools");
    }
    const path = `access-groups/${h.group.id}/grants/${h.work.id}/tools`;
    const stale = await h.request(path, "PUT", {
      revision: current.revision,
      mode: "selected",
      changes: [
        readTool,
        {
          ...writeTool,
          observationRevision: writeTool.observationRevision + 1,
        },
      ],
    });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe("TOOL_POLICY_CHANGED");
    const after = await controls.inventory();
    expect(after.revision).toBe(current.revision);
    expect(after.mode).toBe("all");
    expect(
      after.tools.every(
        (tool: { selection: unknown }) => tool.selection === null,
      ),
    ).toBe(true);
    const duplicate = await h.request(path, "PUT", {
      revision: current.revision,
      mode: "selected",
      changes: [readTool, readTool],
    });
    expect(duplicate.status).toBe(400);
    const foreign = await h.request(path, "PUT", {
      revision: current.revision,
      mode: "selected",
      changes: [
        readTool,
        { ...writeTool, toolId: "00000000-0000-4000-8000-000000000001" },
      ],
    });
    expect(foreign.body.error.code).toBe("TOOL_POLICY_CHANGED");
    expect((await controls.inventory()).revision).toBe(current.revision);
    const consumer = await fetch(
      `${installation.url}/api/management/v1/${path}`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${h.tokens.access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          revision: current.revision,
          mode: "all",
          changes: [],
        }),
      },
    );
    expect(consumer.status).toBe(401);
    const saved = await h.request(path, "PUT", {
      revision: current.revision,
      mode: "selected",
      changes: [readTool, { ...writeTool, selected: false, blocked: true }],
    });
    expect(saved.status).toBe(200);
    expect(saved.body.revision).toBe(current.revision + 1);
    expect(saved.body.mode).toBe("selected");
    expect(
      saved.body.tools.find(
        (tool: PolicyInventory["tools"][number]) => tool.id === readTool.toolId,
      ).effective.allowed,
    ).toBe(true);
    expect(
      saved.body.tools.find(
        (tool: PolicyInventory["tools"][number]) =>
          tool.id === writeTool.toolId,
      ).effective,
    ).toMatchObject({
      allowed: false,
      reason: "blocked",
    });
    const denied = await h.call({
      toolId: writeTool.toolId,
      definitionFingerprint: writeTool.definitionFingerprint,
    });
    expect(denied.error?.data.code).toBe("TOOL_UNAVAILABLE");
    expect(h.upstream.sideEffects()).toBe(0);
    const changedAgain = await h.request(path, "PUT", {
      revision: saved.body.revision,
      mode: "all",
      changes: [{ ...readTool, selected: undefined, blocked: true }],
    });
    expect(changedAgain.status).toBe(200);
    expect(
      changedAgain.body.tools.find(
        (tool: PolicyInventory["tools"][number]) => tool.id === readTool.toolId,
      ).selection.state,
    ).toBe("current");
    expect(
      changedAgain.body.tools.find(
        (tool: PolicyInventory["tools"][number]) => tool.id === readTool.toolId,
      ).effective.reason,
    ).toBe("blocked");
    const management = await issue(installation.url, h.cookie);
    const cli = await installation
      .launch(
        [
          "tool-policy",
          "save",
          "--url",
          installation.url,
          "--group-id",
          h.group.id,
          "--connection-id",
          h.work.id,
          "--input-stdin",
          "--json",
        ],
        false,
        JSON.stringify({
          revision: changedAgain.body.revision,
          mode: "selected",
          changes: [{ ...readTool, selected: undefined, blocked: false }],
        }),
        { PATCHBAY_MANAGEMENT_TOKEN: management.token },
      )
      .result();
    expect(cli.code, cli.stderr).toBe(0);
    const cliSaved: PolicyInventory = JSON.parse(cli.stdout);
    expect(cliSaved.mode).toBe("selected");
    expect(
      cliSaved.tools.find((tool) => tool.id === readTool.toolId)?.effective
        .allowed,
    ).toBe(true);
    expect(h.upstream.sideEffects()).toBe(0);
  } finally {
    await h.close();
  }
});

test("compact table distinguishes inherited access from effects and bulk edits affect only visible selected rows", async ({
  installation,
  page,
}, testInfo) => {
  const h = await policyHarness(installation, page);
  try {
    h.upstream.controls.tools = [
      compactTool("accept-deploy"),
      compactTool("read-a"),
      compactTool("read-b"),
      ...Array.from({ length: 9 }, (_, index) =>
        compactTool(`tool-${index + 1}`),
      ),
    ];
    expect(
      (await h.request(`connections/${h.work.id}/probe`, "POST")).status,
    ).toBe(200);
    const observed: PolicyInventory = await policyControls(h).inventory();
    for (const [name, classification] of [
      ["accept-deploy", "mutating"],
      ["read-a", "read-only"],
    ] as const) {
      const tool = observed.tools.find((tool) => tool.name === name);
      if (!tool) {
        throw new Error("Expected a controlled tool to review");
      }
      const reviewed = await h.request(
        `connections/${h.work.id}/tools/${tool.id}/classification`,
        "PUT",
        {
          definitionFingerprint: tool.fingerprint,
          observationRevision: tool.observationRevision,
          classificationRevision: tool.classificationRevision,
          classification,
        },
      );
      expect(reviewed.status).toBe(200);
    }
    await openOwnerPolicyGroup(page, installation.url);
    await page
      .getByRole("link", { name: "Manage Work tools", exact: true })
      .click();
    await expect(
      page.getByRole("table", { name: "Tool permissions", exact: true }),
    ).toBeVisible();
    const deploy = page.getByRole("row", {
      name: "accept-deploy",
      exact: true,
    });
    await expect(
      deploy.getByText("Allowed by All tools", { exact: true }),
    ).toBeVisible();
    await expect(
      deploy.getByText("Writes / changes data", { exact: true }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("row", { name: "read-a", exact: true })
        .getByText("Read-only", { exact: true }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("row", { name: "read-b", exact: true })
        .getByText("Unreviewed", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("11 unreviewed", { exact: true }),
    ).toBeVisible();
    await page.getByLabel("Filter by reviewed effect", { exact: true }).click();
    await page.getByRole("option", { name: "Read-only", exact: true }).click();
    await expect(
      page.getByRole("row", { name: "read-a", exact: true }),
    ).toBeVisible();
    await expect(deploy).toHaveCount(0);
    await page.getByLabel("Filter by reviewed effect", { exact: true }).click();
    await page
      .getByRole("option", { name: "All effects", exact: true })
      .click();
    await expect(
      deploy.getByLabel("Group rule for accept-deploy", { exact: true }),
    ).toContainText("Use group rule");
    await expect(page.getByText("12 allowed", { exact: true })).toBeVisible();
    await page
      .getByRole("checkbox", {
        name: "Select up to 50 visible rows",
        exact: true,
      })
      .check();
    await page.getByLabel("Search tools", { exact: true }).fill("read-");
    await expect(
      page.getByText("2 visible rows selected", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Block selected rows", exact: true })
      .click();
    await expect(page.getByText("12 allowed", { exact: true })).toBeVisible();
    await page
      .getByRole("button", { name: "Save changes", exact: true })
      .click();
    await expect(page.getByText("10 allowed", { exact: true })).toBeVisible();
    const current = await policyControls(h).inventory();
    expect(
      current.tools
        .filter((tool: { blocked: boolean }) => tool.blocked)
        .map((tool: { name: string }) => tool.name),
    ).toEqual(["read-a", "read-b"]);
    await page.getByLabel("Filter by access", { exact: true }).click();
    await page.getByRole("option", { name: "Denied", exact: true }).click();
    await expect(
      page.getByRole("row", { name: "read-a", exact: true }),
    ).toBeVisible();
    await expect(deploy).toHaveCount(0);
    await page.getByLabel("Filter by access", { exact: true }).click();
    await page.getByRole("option", { name: "All access", exact: true }).click();
    await expect(page.getByRole("listbox")).toBeHidden();
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({
      path: testInfo.outputPath("tools-table-desktop.png"),
      fullPage: true,
    });
    await page.emulateMedia({ colorScheme: "dark" });
    await expect
      .poll(() =>
        page.evaluate(() =>
          document.documentElement.classList.contains("dark"),
        ),
      )
      .toBe(true);
    await page.screenshot({
      path: testInfo.outputPath("tools-table-dark.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: testInfo.outputPath("tools-table-mobile.png"),
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    expect(h.upstream.sideEffects()).toBe(0);
  } finally {
    await h.close();
  }
});

test("bulk policy controls bound a save to 50 rows and leave other tools available", async ({
  installation,
  page,
}) => {
  const h = await policyHarness(installation, page);
  try {
    h.upstream.controls.tools = Array.from({ length: 60 }, (_, index) =>
      compactTool(`tool-${String(index).padStart(2, "0")}`),
    );
    expect(
      (await h.request(`connections/${h.work.id}/probe`, "POST")).status,
    ).toBe(200);
    await openOwnerPolicyGroup(page, installation.url);
    await page
      .getByRole("link", { name: "Manage Work tools", exact: true })
      .click();
    await page.getByLabel("Search tools", { exact: true }).fill("tool-");
    await page
      .getByRole("checkbox", {
        name: "Select up to 50 visible rows",
        exact: true,
      })
      .check();
    await expect(
      page.getByText("50 visible rows selected", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("checkbox", { name: "Select row tool-59", exact: true }),
    ).toBeDisabled();
    await page
      .getByRole("button", { name: "Block selected rows", exact: true })
      .click();
    await expect(
      page.getByLabel("Group rule for tool-59", { exact: true }),
    ).toBeDisabled();
    await page
      .getByRole("button", { name: "Save changes", exact: true })
      .click();
    await expect(page.getByText("10 allowed", { exact: true })).toBeVisible();
    const saved: PolicyInventory = await policyControls(h).inventory();
    expect(saved.tools.filter((tool) => tool.blocked)).toHaveLength(50);
    expect(
      saved.tools.find((tool) => tool.name === "tool-59")?.effective.allowed,
    ).toBe(true);
    expect(h.upstream.sideEffects()).toBe(0);
  } finally {
    await h.close();
  }
});
