import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { controlledClient } from "./consumer-client.js";
import { consumerInstallation } from "./consumer-installation.js";
import { expect, test } from "./installation.js";
import { password } from "./management.js";
import { externalSearchItems } from "./search-inventory.js";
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
    const found = await rpc(
      group.resource,
      tokens.access_token,
      "patchbay.search",
      {
        connectionId: connection.id,
      },
    );
    const item = found.result.structuredContent.items[0];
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
    const refreshed = await rpc(
      group.resource,
      tokens.access_token,
      "patchbay.search",
      {
        connectionId: connection.id,
      },
    );
    const expensive = refreshed.result.structuredContent.items[0];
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
  const tool = (name: string) => {
    return {
      name,
      inputSchema: {
        type: "object",
        properties: { query: { type: "string" } },
        additionalProperties: false,
      },
    };
  };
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
    const failedRefresh = await rpc(
      group.resource,
      tokens.access_token,
      "patchbay.search",
      {},
    );
    expect(failedRefresh.error?.data.code).toBe("CONNECTION_REAUTH_REQUIRED");
    const savedAfterRejection = await (
      await fetch(`${base}/${id}`, { headers: app.headers })
    ).json();
    expect(savedAfterRejection.credential.status).toBe("ready");
    const scopeId = added.body.credentialScopes[0].id;
    const replacement = await fetch(
      `${base}/${id}/credential-scopes/${scopeId}`,
      {
        method: "PATCH",
        headers: app.headers,
        body: JSON.stringify({
          revision: added.body.revision,
          credential: { type: "bearer", secret: "books-canary" },
        }),
      },
    );
    expect(replacement.status).toBe(200);
    delete upstream.controls.callMode;
    const recovered = await rpc(
      group.resource,
      tokens.access_token,
      "patchbay.search",
      {},
    );
    expect(
      externalSearchItems(recovered.result.structuredContent.items),
    ).toHaveLength(3);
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
  const tool = (name: string, description = "Stable") => {
    return {
      name,
      description,
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
    };
  };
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
      confirmFreezeAccess: true,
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
      (
        await request(`/${primary.id}/credential-scopes`, {
          revision: primary.revision,
          label: "Other",
          sourceIdentity: "bank-data-installation",
          confirmSameSource: true,
          credential: { type: "bearer", secret: "source-books-canary" },
        })
      ).body.error.code,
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
    await request(`/${primary.id}/probe`, {});
    const policyUrl = `${installation.url}/api/management/v1/access-groups/${group.id}/grants/${primary.id}/tools`;
    const inventory = await (
      await fetch(policyUrl, { headers: app.headers })
    ).json();
    const selectedBank = inventory.tools.find(
      (tool: { name: string }) => tool.name === "bank",
    );
    const selected = await fetch(`${policyUrl}/${selectedBank.id}`, {
      method: "PUT",
      headers: app.headers,
      body: JSON.stringify({
        revision: inventory.revision,
        definitionFingerprint: selectedBank.fingerprint,
        observationRevision: selectedBank.observationRevision,
        selected: true,
      }),
    });
    expect(selected.status).toBe(200);
    const sourceOnly = await app.group("Source-only clients");
    const both = await app.group("Both original inventories");
    const setMode = async (
      groupId: string,
      connectionId: string,
      mode: string,
    ) => {
      const current = await (
        await fetch(
          `${installation.url}/api/management/v1/access-groups/${groupId}`,
          { headers: app.headers },
        )
      ).json();
      const response = await fetch(
        `${installation.url}/api/management/v1/access-groups/${groupId}/grants/${connectionId}`,
        {
          method: "PUT",
          headers: app.headers,
          body: JSON.stringify({ revision: current.revision, mode }),
        },
      );
      expect(response.status).toBe(200);
    };
    await setMode(sourceOnly.id, source.id, "all");
    const unsafe = await request(`/${primary.id}/consolidate`, input);
    expect(unsafe.body.error.code).toBe("CONSOLIDATION_POLICY_CONFLICT");
    expect(
      await (await fetch(base, { headers: app.headers })).json(),
    ).toHaveLength(2);
    const unchanged = await (
      await fetch(
        `${installation.url}/api/management/v1/access-groups/${sourceOnly.id}`,
        { headers: app.headers },
      )
    ).json();
    expect(unchanged.grants).toEqual([
      { connectionId: source.id, mode: "all" },
    ]);
    await setMode(sourceOnly.id, source.id, "selected");
    await request(`/${source.id}/probe`, {});
    const sourcePolicyUrl = `${installation.url}/api/management/v1/access-groups/${sourceOnly.id}/grants/${source.id}/tools`;
    const sourceInventory = await (
      await fetch(sourcePolicyUrl, { headers: app.headers })
    ).json();
    const record = sourceInventory.tools.find(
      (tool: { name: string }) => tool.name === "record",
    );
    expect(
      (
        await fetch(`${sourcePolicyUrl}/${record.id}`, {
          method: "PUT",
          headers: app.headers,
          body: JSON.stringify({
            revision: sourceInventory.revision,
            definitionFingerprint: record.fingerprint,
            observationRevision: record.observationRevision,
            selected: true,
          }),
        })
      ).status,
    ).toBe(200);
    await setMode(both.id, primary.id, "all");
    await setMode(both.id, source.id, "all");
    const consolidated = await request(`/${primary.id}/consolidate`, input);
    expect(consolidated.status, JSON.stringify(consolidated)).toBe(200);
    for (const [groupId, expected] of [
      [sourceOnly.id, ["record"]],
      [both.id, ["bank", "record", "shared"]],
    ] as const) {
      const policy = await (
        await fetch(
          `${installation.url}/api/management/v1/access-groups/${groupId}/grants/${primary.id}/tools`,
          { headers: app.headers },
        )
      ).json();
      expect(policy.mode).toBe("selected");
      expect(
        policy.tools
          .filter(
            (tool: {
              effective: {
                allowed: boolean;
              };
            }) => {
              return tool.effective.allowed;
            },
          )
          .map((tool: { name: string }) => tool.name)
          .sort(),
      ).toEqual(expected);
    }
    let scopes = consolidated.body.credentialScopes;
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
    expect(
      externalSearchItems(restricted.result.structuredContent.items).map(
        (item: { toolName: string }) => item.toolName,
      ),
    ).toEqual(["bank"]);
    const discoveries = upstream.calls.filter(
      (call) => call.method === "tools/list",
    ).length;
    upstream.controls.holdList = true;
    const preparedCall = rpc(
      group.resource,
      tokens.access_token,
      "patchbay.call",
      {
        connectionId: primary.id,
        toolId: selectedBank.id,
        definitionFingerprint: selectedBank.fingerprint,
        arguments: {},
      },
    );
    await expect
      .poll(() => {
        return upstream.calls.filter((call) => call.method === "tools/list")
          .length;
      })
      .toBeGreaterThan(discoveries);
    const rotated = await request(
      `/${primary.id}/credential-scopes/${scopes[0].id}`,
      {
        revision: consolidated.body.revision,
        credential: { type: "bearer", secret: "source-books-canary" },
      },
      "PATCH",
    );
    expect(rotated.status).toBe(200);
    consolidated.body = rotated.body;
    scopes = rotated.body.credentialScopes;
    upstream.controls.holdList = false;
    upstream.release();
    expect((await preparedCall).error?.data.code).toBe(
      "TOOL_DEFINITION_CHANGED",
    );
    expect(
      upstream.calls.filter((call) => call.method === "tools/call"),
    ).toHaveLength(0);
    await request(`/${primary.id}/probe`, {});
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
    const protocolEdit = await request(
      `/${primary.id}`,
      {
        revision: consolidated.body.revision,
        name: consolidated.body.name,
        providerName: consolidated.body.providerName,
        adapter: "remote-mcp",
        endpoint: upstream.endpoint,
        network: "internal",
        allowPlaintextCredentials: true,
        protocolVersion: "2025-06-18",
        credential: { type: "bearer" },
      },
      "PATCH",
    );
    expect(protocolEdit.status).toBe(200);
    consolidated.body = protocolEdit.body;
    scopes = protocolEdit.body.credentialScopes;
    const protocolProbe = await request(`/${primary.id}/probe`, {});
    expect(
      protocolProbe.body.tools.filter(
        (tool: { available: boolean }) => tool.available,
      ),
    ).toHaveLength(3);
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
  const tool = (name: string) => {
    return {
      name,
      inputSchema: { type: "object", properties: {} },
    };
  };
  upstream.controls.scopedTools = {
    "Bearer ui-bank": [tool("bank_read")],
    "ui-books": [tool("book_read"), tool("record")],
    "ui-books-replacement": [tool("book_read"), tool("record")],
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
            credential:
              name === "Books"
                ? { type: "header", headerName: "X-Account-Key", secret }
                : { type: "bearer", secret },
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
    await page.getByRole("link", { name: "Inspect Bank", exact: true }).click();
    await page
      .getByRole("link", { name: "Authentication", exact: true })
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
      .getByRole("checkbox", {
        name: "Keep current access and require selection for future tools",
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
      page.getByRole("article", {
        name: "Bookkeeping credential",
        exact: true,
      }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Refresh tools", exact: true })
      .click();
    await expect(
      page.getByText("Tools refreshed. 3 supported tools."),
    ).toBeVisible();
    await page.getByText("Replace Bookkeeping token", { exact: true }).click();
    await page
      .getByLabel("Replacement token", { exact: true })
      .fill("ui-books-replacement");
    await page
      .getByRole("button", { name: "Save replacement token", exact: true })
      .click();
    await expect(page).toHaveURL(/\/connections\/[^/]+\/authentication$/);
    await page
      .getByRole("button", { name: "Refresh tools", exact: true })
      .click();
    await expect(
      page.getByText("Tools refreshed. 3 supported tools."),
    ).toBeVisible();
    const saved = await (
      await fetch(`${installation.url}/api/management/v1/connections`, {
        headers: app.headers,
      })
    ).json();
    expect(saved[0].credentialScopes[0].credentialType).toBe("header");
    expect(saved[0].credentialScopes[0].headerName).toBe("X-Account-Key");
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
test("credential scopes share the cumulative raw discovery byte budget even for rejected definitions", async ({
  installation,
}) => {
  const upstream = await upstreamFixture();
  const app = await consumerInstallation(installation);
  const invalid = {
    name: "large",
    inputSchema: { type: "object", unsupported: "x".repeat(2300000) },
  };
  upstream.controls.scopedTools = {
    "Bearer budget-a": [invalid],
    "Bearer budget-b": [invalid],
  };
  try {
    const base = `${installation.url}/api/management/v1/connections`;
    const created = await fetch(base, {
      method: "POST",
      headers: app.headers,
      body: JSON.stringify({
        name: "Budget",
        providerName: "Fixture",
        endpoint: upstream.endpoint,
        network: "internal",
        allowPlaintextCredentials: true,
        protocolVersion: "2025-11-25",
        credential: { type: "bearer", secret: "budget-a" },
      }),
    });
    expect(created.status).toBe(200);
    const connection = await created.json();
    const added = await fetch(`${base}/${connection.id}/credential-scopes`, {
      method: "POST",
      headers: app.headers,
      body: JSON.stringify({
        revision: connection.revision,
        label: "Other",
        sourceIdentity: "budget-fixture",
        confirmSameSource: true,
        credential: { type: "bearer", secret: "budget-b" },
      }),
    });
    expect(added.status).toBe(200);
    const probe = await fetch(`${base}/${connection.id}/probe`, {
      method: "POST",
      headers: app.headers,
    });
    const result = await probe.json();
    expect(result.error?.code).toBe("UPSTREAM_TOO_LARGE");
    expect((await fetch(`${installation.url}/health/ready`)).status).toBe(200);
    expect(
      upstream.calls.filter((call) => call.method === "tools/call"),
    ).toHaveLength(0);
  } finally {
    await upstream.close();
  }
});

test("held consolidations share discovery admission and abort during bounded shutdown", async ({
  installation,
}) => {
  const upstream = await upstreamFixture();
  const app = await consumerInstallation(installation);
  const base = `${installation.url}/api/management/v1/connections`;
  try {
    const created = [];
    for (const name of ["Primary", "Source"]) {
      const response = await fetch(base, {
        method: "POST",
        headers: app.headers,
        body: JSON.stringify({
          name,
          providerName: "Fixture",
          endpoint: upstream.endpoint,
          network: "internal",
          allowPlaintextCredentials: true,
          protocolVersion: "2025-11-25",
          credential: { type: "bearer", secret: `${name}-capacity-canary` },
        }),
      });
      expect(response.status).toBe(200);
      created.push(await response.json());
    }
    const [target, source] = created;
    const input = {
      revision: target.revision,
      sourceId: source.id,
      sourceRevision: source.revision,
      label: "Other",
      sourceIdentity: "capacity-fixture",
      confirmSameSource: true,
      confirmFreezeAccess: true,
    };
    const consolidate = () =>
      fetch(`${base}/${target.id}/consolidate`, {
        method: "POST",
        headers: app.headers,
        body: JSON.stringify(input),
      });
    upstream.controls.holdList = true;
    const pending = [
      consolidate()
        .then((response) => response.text())
        .catch(() => "closed"),
      consolidate()
        .then((response) => response.text())
        .catch(() => "closed"),
    ];
    await expect
      .poll(
        () =>
          upstream.calls.filter((call) => call.method === "tools/list").length,
      )
      .toBe(2);
    const rejected = await consolidate();
    expect((await rejected.json()).error.code).toBe("SERVER_BUSY");
    const before = Date.now();
    await app.server.stop();
    expect(Date.now() - before).toBeLessThan(6000);
    await Promise.all(pending);
    expect(
      upstream.calls.filter((call) => call.method === "tools/call"),
    ).toHaveLength(0);
    const server = app.serve();
    await server.ready();
    const retained = await (await fetch(base, { headers: app.headers })).json();
    expect(retained).toHaveLength(2);
    expect(
      retained.every(
        (connection: { credentialScopes: unknown[]; revision: number }) =>
          connection.credentialScopes.length === 0 && connection.revision === 1,
      ),
    ).toBe(true);
  } finally {
    upstream.release();
    await upstream.close();
  }
});
