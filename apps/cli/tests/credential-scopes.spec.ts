import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { controlledClient } from "./consumer-client.js";
import { consumerInstallation } from "./consumer-installation.js";
import { expect, test } from "./installation.js";
import { password } from "./management.js";
import { upstreamFixture } from "./upstream.js";

async function rpc(
  resource: string,
  token: string,
  name: string,
  args: unknown,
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
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  const text = await response.text();
  return JSON.parse(
    text.startsWith("event:")
      ? text
          .split("\n")
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5))
          .join("\n")
      : text,
  );
}

test("MCP patterns and property names retain restrictions through consumer dispatch", async ({
  installation,
  page,
}) => {
  const upstream = await upstreamFixture();
  const app = await consumerInstallation(installation);
  const client = await controlledClient(installation.url);
  try {
    upstream.controls.tools = [
      {
        name: "search",
        inputSchema: {
          $schema: "http://json-schema.org/draft-07/schema#",
          type: "object",
          properties: {
            query: { type: "string", pattern: "^[A-Z]{3}$" },
            metadata: {
              type: "object",
              propertyNames: { pattern: "^[a-z]+$" },
              additionalProperties: { type: "string" },
            },
          },
          required: ["query"],
          additionalProperties: false,
        },
      },
    ];
    const created = await fetch(
      `${installation.url}/api/management/v1/connections`,
      {
        method: "POST",
        headers: app.headers,
        body: JSON.stringify({
          name: "Patterns",
          providerName: "Fixture",
          endpoint: upstream.endpoint,
          network: "internal",
          allowPlaintextCredentials: true,
          protocolVersion: "2025-11-25",
          credential: { type: "bearer", secret: "pattern-token-canary" },
        }),
      },
    );
    expect(created.status).toBe(200);
    const connection = await created.json();
    const probe = await fetch(
      `${installation.url}/api/management/v1/connections/${connection.id}/probe`,
      { method: "POST", headers: app.headers },
    );
    const observed = await probe.json();
    expect(observed.tools[0].available, JSON.stringify(observed)).toBe(true);
    const group = await app.group("Patterns");
    expect(
      (
        await fetch(
          `${installation.url}/api/management/v1/access-groups/${group.id}/grants/${connection.id}`,
          {
            method: "PUT",
            headers: app.headers,
            body: JSON.stringify({ revision: group.revision, mode: "all" }),
          },
        )
      ).status,
    ).toBe(200);
    const tokens = await client.enroll(page, group.resource, group.password);
    const item = (
      await rpc(group.resource, tokens.access_token, "patchbay.search", {})
    ).result.structuredContent.items[0];
    for (const args of [
      { query: "abc" },
      { query: "ABC", metadata: { "bad-key": "x" } },
    ]) {
      const denied = await rpc(
        group.resource,
        tokens.access_token,
        "patchbay.call",
        {
          connectionId: connection.id,
          toolId: item.toolId,
          definitionFingerprint: item.definitionFingerprint,
          arguments: args,
        },
      );
      expect(denied.error?.data.code).toBe("INPUT_INVALID");
    }
    expect(
      upstream.calls.filter((c) => c.method === "tools/call"),
    ).toHaveLength(0);
    const result = await rpc(
      group.resource,
      tokens.access_token,
      "patchbay.call",
      {
        connectionId: connection.id,
        toolId: item.toolId,
        definitionFingerprint: item.definitionFingerprint,
        arguments: { query: "ABC", metadata: { valid: "x" } },
      },
    );
    expect(result.result?.content).toBeDefined();
    expect(
      upstream.calls.filter((c) => c.method === "tools/call"),
    ).toHaveLength(1);
    upstream.controls.tools = [
      {
        name: "expensive",
        inputSchema: {
          type: "object",
          properties: { query: { type: "string", pattern: "(a+)+$" } },
          required: ["query"],
        },
      },
    ];
    const expensive = (
      await rpc(group.resource, tokens.access_token, "patchbay.search", {})
    ).result.structuredContent.items[0];
    const call = rpc(group.resource, tokens.access_token, "patchbay.call", {
      connectionId: connection.id,
      toolId: expensive.toolId,
      definitionFingerprint: expensive.definitionFingerprint,
      arguments: { query: `${"a".repeat(10000)}!` },
    });
    const healthy = await fetch(`${installation.url}/health/ready`);
    expect(healthy.status).toBe(200);
    expect((await call).error?.data.code).toBe("UPSTREAM_INVALID_RESULT");
    expect(
      upstream.calls.filter((c) => c.method === "tools/call"),
    ).toHaveLength(1);
  } finally {
    await client.close();
    await upstream.close();
  }
});

test("one Connection routes complementary scopes, overlaps safely and never retries denied calls", async ({
  installation,
  page,
}) => {
  const upstream = await upstreamFixture();
  const app = await consumerInstallation(installation);
  const client = await controlledClient(installation.url);
  const tool = (name: string) => ({
    name,
    inputSchema: {
      type: "object",
      properties: { query: { type: "string" } },
      additionalProperties: false,
    },
  });
  upstream.controls.scopedTools = {
    "Bearer bank-canary": [tool("bank_read"), tool("shared_read")],
    "Bearer books-canary": [tool("shared_read"), tool("record")],
  };
  try {
    const base = `${installation.url}/api/management/v1/connections`;
    const post = async (path: string, body: unknown) => {
      const response = await fetch(`${base}${path}`, {
        method: "POST",
        headers: app.headers,
        body: JSON.stringify(body),
      });
      return { status: response.status, body: await response.json() };
    };
    const created = await post("", {
      name: "Bank",
      providerName: "Bank",
      endpoint: upstream.endpoint,
      network: "internal",
      allowPlaintextCredentials: true,
      protocolVersion: "2025-11-25",
      credential: { type: "bearer", secret: "bank-canary" },
    });
    expect(created.status).toBe(200);
    const id = created.body.id;
    const added = await post(`/${id}/credential-scopes`, {
      revision: created.body.revision,
      label: "Bookkeeping",
      sourceIdentity: "fixture-account",
      confirmSameSource: true,
      credential: { type: "bearer", secret: "books-canary" },
    });
    expect(added.status, JSON.stringify(added)).toBe(200);
    expect(JSON.stringify(added.body)).not.toContain("books-canary");
    const probe = await post(`/${id}/probe`, {});
    expect(
      probe.body.tools.filter((t: { available: boolean }) => t.available),
    ).toHaveLength(3);
    const group = await app.group("Scoped Bank");
    expect(
      (
        await fetch(
          `${installation.url}/api/management/v1/access-groups/${group.id}/grants/${id}`,
          {
            method: "PUT",
            headers: app.headers,
            body: JSON.stringify({ revision: group.revision, mode: "all" }),
          },
        )
      ).status,
    ).toBe(200);
    const tokens = await client.enroll(page, group.resource, group.password);
    const search = await rpc(
      group.resource,
      tokens.access_token,
      "patchbay.search",
      {},
    );
    const items = search.result.structuredContent.items;
    const call = async (name: string) => {
      const item = items.find((i: { toolName: string }) => i.toolName === name);
      return rpc(group.resource, tokens.access_token, "patchbay.call", {
        connectionId: id,
        toolId: item.toolId,
        definitionFingerprint: item.definitionFingerprint,
        arguments: {},
      });
    };
    for (const name of ["bank_read", "shared_read", "record"]) {
      expect((await call(name)).result?.content).toBeDefined();
    }
    expect(
      upstream.calls
        .filter((c) => c.method === "tools/call")
        .map((c) => [c.toolName, c.authorization]),
    ).toEqual([
      ["bank_read", "Bearer bank-canary"],
      ["shared_read", "Bearer bank-canary"],
      ["record", "Bearer books-canary"],
    ]);
    upstream.controls.callMode = "forbidden";
    expect((await call("record")).error?.data.code).toBe(
      "CONNECTION_REAUTH_REQUIRED",
    );
    expect(
      upstream.calls.filter((c) => c.method === "tools/call"),
    ).toHaveLength(4);
    expect(
      upstream.calls.filter((c) => c.method === "tools/call").at(-1)
        ?.authorization,
    ).toBe("Bearer books-canary");
  } finally {
    await client.close();
    await upstream.close();
  }
});

test("supported consolidation preserves encrypted scopes across restart and refuses grant/account broadening", async ({
  installation,
  page,
}) => {
  const upstream = await upstreamFixture();
  const app = await consumerInstallation(installation);
  const client = await controlledClient(installation.url);
  const tool = (name: string, description = "Stable") => ({
    name,
    description,
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  });
  upstream.controls.scopedTools = {
    "Bearer source-bank-canary": [tool("bank"), tool("shared")],
    "Bearer source-books-canary": [tool("record"), tool("shared")],
    "Bearer replacement-books-canary": [
      tool("record"),
      tool("shared", "Conflicting account definition"),
    ],
  };
  const base = `${installation.url}/api/management/v1/connections`;
  const request = async (path: string, body: unknown, method = "POST") => {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: app.headers,
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const create = async (name: string, secret: string) => {
    const result = await request("", {
      name,
      providerName: "Bank",
      endpoint: upstream.endpoint,
      network: "internal",
      allowPlaintextCredentials: true,
      protocolVersion: "2025-11-25",
      credential: { type: "bearer", secret },
    });
    expect(result.status).toBe(200);
    return result.body;
  };
  try {
    const primary = await create("One bank", "source-bank-canary");
    const source = await create("Bookkeeping", "source-books-canary");
    const input = {
      revision: primary.revision,
      sourceId: source.id,
      sourceRevision: source.revision,
      label: "Bookkeeping",
      sourceIdentity: "bank-data-installation",
      confirmSameSource: true,
    };
    expect(
      (
        await request(`/${primary.id}/consolidate`, {
          ...input,
          confirmSameSource: false,
        })
      ).status,
    ).toBe(400);
    const group = await app.group("Existing clients");
    let grant = await fetch(
      `${installation.url}/api/management/v1/access-groups/${group.id}/grants/${primary.id}`,
      {
        method: "PUT",
        headers: app.headers,
        body: JSON.stringify({ revision: group.revision, mode: "all" }),
      },
    );
    expect(grant.status).toBe(200);
    expect(
      (await request(`/${primary.id}/consolidate`, input)).body.error.code,
    ).toBe("CONNECTION_GRANTED");
    const groupState = await (
      await fetch(
        `${installation.url}/api/management/v1/access-groups/${group.id}`,
        { headers: app.headers },
      )
    ).json();
    grant = await fetch(
      `${installation.url}/api/management/v1/access-groups/${group.id}/grants/${primary.id}`,
      {
        method: "PUT",
        headers: app.headers,
        body: JSON.stringify({
          revision: groupState.revision,
          mode: "selected",
        }),
      },
    );
    expect(grant.status).toBe(200);
    const consolidated = await request(`/${primary.id}/consolidate`, input);
    expect(consolidated.status, JSON.stringify(consolidated)).toBe(200);
    const scopes = consolidated.body.credentialScopes;
    expect(scopes).toHaveLength(1);
    expect(JSON.stringify(consolidated)).not.toContain("source-books-canary");
    const list = await (await fetch(base, { headers: app.headers })).json();
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe(primary.id);
    expect(
      (
        await request(`/${primary.id}/credential-scopes`, {
          revision: consolidated.body.revision,
          label: "Other",
          sourceIdentity: "different-account",
          confirmSameSource: true,
          credential: { type: "bearer", secret: "other-account-canary" },
        })
      ).status,
    ).toBe(400);
    const observed = await request(`/${primary.id}/probe`, {});
    expect(
      observed.body.tools.filter((t: { available: boolean }) => t.available),
    ).toHaveLength(3);
    const tokens = await client.enroll(page, group.resource, group.password);
    const restricted = await rpc(
      group.resource,
      tokens.access_token,
      "patchbay.search",
      {},
    );
    expect(restricted.result.structuredContent.items).toHaveLength(0);
    await app.server.stop();
    for (const file of ["patchbay.sqlite", "installation.key"]) {
      // Credential persistence is encrypted; file names are installation contract inputs.
      const bytes = await readFile(join(installation.dataDir, file));
      expect(bytes.includes(Buffer.from("source-books-canary"))).toBe(false);
      expect(bytes.includes(Buffer.from("source-bank-canary"))).toBe(false);
    }
    const inspected = await installation
      .launch(
        [
          "connection",
          "inspect",
          "--data-dir",
          installation.dataDir,
          "--id",
          primary.id,
          "--input-stdin",
          "--json",
        ],
        false,
        JSON.stringify({ password }),
      )
      .result();
    expect(inspected.code, inspected.stderr).toBe(0);
    expect(JSON.parse(inspected.stdout).credentialScopes).toEqual(scopes);
    const archive = join(installation.directory, "scopes.pby");
    const exportResult = await installation
      .launch(
        [
          "backup",
          "export",
          "--data-dir",
          installation.dataDir,
          "--output",
          archive,
          "--backup-secret-stdin",
          "--json",
        ],
        false,
        "Scope recovery backup passphrase",
      )
      .result();
    expect(exportResult.code, exportResult.stderr).toBe(0);
    const passwordFile = join(installation.directory, "restore-password");
    const restoredPassword = "Credential scope restored Owner password 123!";
    await writeFile(passwordFile, restoredPassword, { mode: 0o600 });
    const destination = join(installation.directory, "restored-scopes");
    const restored = await installation
      .launch(
        [
          "backup",
          "restore",
          "--input",
          archive,
          "--data-dir",
          destination,
          "--origin",
          installation.url,
          "--backup-secret-stdin",
          "--password-file",
          passwordFile,
          "--yes",
          "--json",
        ],
        false,
        "Scope recovery backup passphrase",
      )
      .result();
    expect(restored.code, restored.stderr).toBe(0);
    const recovered = await installation
      .launch(
        [
          "connection",
          "inspect",
          "--data-dir",
          destination,
          "--id",
          primary.id,
          "--input-stdin",
          "--json",
        ],
        false,
        JSON.stringify({ password: restoredPassword }),
      )
      .result();
    expect(recovered.code, recovered.stderr).toBe(0);
    expect(JSON.parse(recovered.stdout).credentialScopes).toEqual(scopes);
    const server = app.serve();
    await server.ready();
    const probeAgain = await request(`/${primary.id}/probe`, {});
    expect(probeAgain.body.tools.map((t: { id: string }) => t.id)).toEqual(
      observed.body.tools.map((t: { id: string }) => t.id),
    );
    const replaced = await request(
      `/${primary.id}/credential-scopes/${scopes[0].id}`,
      {
        revision: consolidated.body.revision,
        credential: { type: "bearer", secret: "replacement-books-canary" },
      },
      "PATCH",
    );
    expect(replaced.status).toBe(200);
    const conflict = await request(`/${primary.id}/probe`, {});
    expect(
      conflict.body.tools.find((t: { name: string }) => t.name === "shared"),
    ).toMatchObject({ available: false, fingerprint: null });
    expect(
      conflict.body.tools.find((t: { name: string }) => t.name === "bank")
        .available,
    ).toBe(true);
    const removed = await request(
      `/${primary.id}/credential-scopes/${scopes[0].id}`,
      { revision: replaced.body.revision },
      "DELETE",
    );
    expect(removed.status).toBe(200);
    const single = await request(`/${primary.id}/probe`, {});
    expect(
      single.body.tools
        .filter((t: { available: boolean }) => t.available)
        .map((t: { name: string }) => t.name)
        .sort(),
    ).toEqual(["bank", "shared"]);
    expect(
      upstream.calls.filter((c) => c.method === "tools/call"),
    ).toHaveLength(0);
  } finally {
    await client.close();
    await upstream.close();
  }
});

test("dashboard consolidates saved credentials without token re-entry on desktop and mobile", async ({
  installation,
  page,
}) => {
  const upstream = await upstreamFixture();
  const app = await consumerInstallation(installation);
  const tool = (name: string) => ({
    name,
    inputSchema: { type: "object", properties: {} },
  });
  upstream.controls.scopedTools = {
    "Bearer ui-bank": [tool("bank_read")],
    "Bearer ui-books": [tool("book_read"), tool("record")],
  };
  try {
    for (const [name, secret] of [
      ["Bank", "ui-bank"],
      ["Books", "ui-books"],
    ]) {
      const created = await fetch(
        `${installation.url}/api/management/v1/connections`,
        {
          method: "POST",
          headers: app.headers,
          body: JSON.stringify({
            name,
            providerName: "Bank Data",
            endpoint: upstream.endpoint,
            network: "internal",
            allowPlaintextCredentials: true,
            protocolVersion: "2025-11-25",
            credential: { type: "bearer", secret },
          }),
        },
      );
      expect(created.status).toBe(200);
    }
    // The fixture browser signs in through the public Owner form.
    await page.goto(`${installation.url}/login`);
    await page.getByLabel("Email", { exact: true }).fill("owner@example.test");
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page
      .getByRole("button", { name: "Inspect Bank", exact: true })
      .click();
    await page
      .getByText("Consolidate a saved Connection", { exact: true })
      .click();
    await page
      .getByLabel("Saved Connection to consolidate", { exact: true })
      .click();
    await page.getByRole("option", { name: "Books", exact: true }).click();
    await page
      .getByLabel("Scope name", { exact: true })
      .first()
      .fill("Bookkeeping");
    await page
      .getByLabel("Source account, service installation or resource", {
        exact: true,
      })
      .fill("Bank Data installation");
    await page
      .getByRole("checkbox", {
        name: "Both credentials belong to the same source account, service installation or resource",
        exact: true,
      })
      .check();
    await page
      .getByRole("button", {
        name: "Consolidate saved credential",
        exact: true,
      })
      .click();
    await expect(
      page.getByText("Bookkeeping · ready", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Refresh tools", exact: true })
      .click();
    await expect(
      page.getByText("Tools refreshed. 3 supported tools."),
    ).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.screenshot({
      path: "/tmp/patchbay-43-scopes-desktop.png",
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(
      page.getByRole("button", { name: "Refresh tools", exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: "/tmp/patchbay-43-scopes-mobile.png",
      fullPage: true,
    });
  } finally {
    await upstream.close();
  }
});
