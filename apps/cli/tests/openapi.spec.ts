import { tryCatch } from "@patchbay/utils";
import { expect, test } from "./installation.js";
import { openapiHarness } from "./openapi.js";
import { externalSearchItems } from "./search-inventory.js";

test("Owner imports an OpenAPI Connection and consumer invokes the exact base-path GET", async ({
  installation,
  page,
}) => {
  const h = await openapiHarness(installation, page);
  try {
    const item = await h.item();
    expect(item.toolName).toBe('["openapi","GET","/items/{id}"]');
    const result = await h.call(item);
    expect(result.result.structuredContent).toEqual({
      id: "answer",
      value: "useful-result-canary",
    });
    expect(h.upstream.requests).toHaveLength(1);
    expect(h.upstream.requests[0]).toMatchObject({
      method: "GET",
      url: "/api/v1/items/answer",
      body: "",
    });
    expect(h.upstream.requests[0]?.headers.cookie).toBeUndefined();
    expect(h.upstream.requests[0]?.headers.authorization).toBeUndefined();
  } finally {
    await h.close();
  }
});

test("raw OpenAPI intake rejects duplicate keys, nonfinite numbers and unpaired surrogates without replacing the working description", async ({
  installation,
  page,
}) => {
  const h = await openapiHarness(installation, page);
  try {
    const before = await h.item();
    const { description } = await import("./openapi.js");
    const valid = JSON.stringify(description(h.upstream.endpoint));
    for (const text of [
      valid.replace('"openapi":"3.1.1"', '"openapi":"3.0.4","openapi":"3.1.1"'),
      valid.replace('"version":"1"', '"version":"1","number":1e999'),
      valid.replace('"title":"Controlled API"', '"title":"\\ud800"'),
      valid.replace('"title":"Controlled API"', '"title":"\\udc00"'),
      valid.replace('"paths":', '"paths": /*comment*/'),
    ]) {
      const denied = await h.upload(text);
      expect(denied.status, text.slice(0, 100)).toBe(400);
      expect(denied.body.error.code).toBe("OPENAPI_INVALID");
    }
    const after = await h.item();
    expect(after.toolId).toBe(before.toolId);
    expect(after.definitionFingerprint).toBe(before.definitionFingerprint);
    const result = await h.call(before);
    expect(result.result).toBeDefined();
    expect(h.upstream.requests).toHaveLength(1);
  } finally {
    await h.close();
  }
});

test("OpenAPI 3.0 local references preserve nullable and exclusive bounds while ambiguous paths are rejected", async ({
  installation,
  page,
}) => {
  const h = await openapiHarness(installation, page);
  try {
    const original = await h.item();
    const { description } = await import("./openapi.js");
    const base = description(h.upstream.endpoint);
    const doc = {
      ...base,
      openapi: "3.0.4",
      components: {
        schemas: {
          Identifier: { type: "integer", minimum: 0, exclusiveMinimum: true },
          Item: {
            type: "object",
            required: ["id", "value"],
            properties: {
              id: { type: "string" },
              value: { type: "string", nullable: true },
            },
            additionalProperties: false,
          },
        },
      },
      paths: {
        "/items/{id}": {
          get: {
            ...base.paths["/items/{id}"].get,
            parameters: [
              {
                name: "id",
                in: "path",
                required: true,
                style: "simple",
                explode: false,
                schema: { $ref: "#/components/schemas/Identifier" },
              },
            ],
            responses: {
              "200": {
                description: "Item",
                content: {
                  "application/json": {
                    schema: { $ref: "#/components/schemas/Item" },
                  },
                },
              },
            },
          },
        },
      },
    };
    const imported = await h.upload(JSON.stringify(doc));
    expect(imported.status, JSON.stringify(imported.body)).toBe(200);
    const item = await h.item();
    expect(item.toolId).toBe(original.toolId);
    expect(item.definitionFingerprint).not.toBe(original.definitionFingerprint);
    const denied = await h.call(item, { path: { id: 0 } });
    expect(denied.error?.data.code).toBe("INPUT_INVALID");
    expect(h.upstream.requests).toHaveLength(0);
    h.upstream.controls.body = '{"id":"answer","value":null}';
    const result = await h.call(item, { path: { id: 2 } });
    expect(result.result.structuredContent).toEqual({
      id: "answer",
      value: null,
    });
    const ambiguous = await h.upload(
      JSON.stringify({
        ...doc,
        paths: { ...doc.paths, "/items/{name}": doc.paths["/items/{id}"] },
      }),
    );
    expect(ambiguous.status).toBe(400);
    expect(h.upstream.requests).toHaveLength(1);
  } finally {
    await h.close();
  }
});

test("generated GET and POST identities serialize only declared path, repeated and comma query, required headers and JSON null", async ({
  installation,
  page,
}) => {
  const h = await openapiHarness(installation, page);
  try {
    const { description } = await import("./openapi.js");
    const base = description(h.upstream.endpoint);
    const operation = base.paths["/items/{id}"].get;
    const doc = {
      ...base,
      paths: {
        "/items/{id}": {
          parameters: operation.parameters,
          get: { ...operation, operationId: "same", parameters: [] },
          post: {
            operationId: "same",
            parameters: [
              {
                name: "tag",
                in: "query",
                style: "form",
                explode: true,
                schema: { type: "array", items: { type: "string" } },
              },
              {
                name: "ids",
                in: "query",
                style: "form",
                explode: false,
                schema: { type: "array", items: { type: "integer" } },
              },
              {
                name: "Notion-Version",
                in: "header",
                required: true,
                style: "simple",
                explode: false,
                schema: { type: "string", enum: ["2026-03-11"] },
              },
            ],
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: {
                    type: ["object", "null"],
                    properties: { count: { type: "integer", minimum: 1 } },
                    additionalProperties: false,
                  },
                },
              },
            },
            responses: operation.responses,
          },
        },
      },
    };
    const imported = await h.upload(JSON.stringify(doc));
    expect(imported.status).toBe(200);
    const searched = await h.rpc("patchbay.search");
    const items = externalSearchItems(searched.result.structuredContent.items);
    expect(items).toHaveLength(2);
    const post = items.find(
      (item: { toolName: string }) =>
        item.toolName === '["openapi","POST","/items/{id}"]',
    );
    const get = items.find(
      (item: { toolName: string }) =>
        item.toolName === '["openapi","GET","/items/{id}"]',
    );
    if (!post || !get) {
      throw new Error(
        "The granted OpenAPI operations must both be discoverable",
      );
    }
    expect(post.toolId).not.toBe(get.toolId);
    const args = {
      path: { id: "a b+é" },
      query: { tag: ["a,b", "c d"], ids: [1, 2] },
      headers: { "Notion-Version": "2026-03-11" },
      body: null,
    };
    const result = await h.call(post, args);
    expect(result.result).toBeDefined();
    expect(h.upstream.requests).toHaveLength(1);
    expect(h.upstream.requests[0]).toMatchObject({
      method: "POST",
      url: "/api/v1/items/a%20b%2B%C3%A9?tag=a%2Cb&tag=c%20d&ids=1,2",
      body: "null",
      headers: {
        "notion-version": "2026-03-11",
        "content-type": "application/json",
      },
    });
    for (const invalid of [
      { ...args, headers: {} },
      { ...args, query: { extra: "no" } },
      { ...args, endpoint: "https://example.com" },
      ...["..", ".", "a/b", "a\\b", "%2F", "%252f", "%2e%2e", "\u0001"].map(
        (id) => ({ ...args, path: { id } }),
      ),
    ]) {
      const denied = await h.call(post, invalid);
      expect(denied.error?.data.code, JSON.stringify(denied)).toBe(
        "INPUT_INVALID",
      );
    }
    expect(h.upstream.requests).toHaveLength(1);
    const getResult = await h.call(get, { path: { id: "answer" } });
    expect(getResult.result).toBeDefined();
    expect(h.upstream.requests[1]?.method).toBe("GET");
  } finally {
    await h.close();
  }
});

test("OpenAPI security alternatives require the applied profile and isolate same-provider Bearer and header credentials", async ({
  installation,
  page,
}) => {
  const h = await openapiHarness(installation, page);
  try {
    const { description } = await import("./openapi.js");
    const base = description(h.upstream.endpoint);
    const doc = {
      ...base,
      components: {
        securitySchemes: {
          Bearer: { type: "http", scheme: "bearer" },
          Key: { type: "apiKey", in: "header", name: "X-Api-Key" },
        },
      },
      security: [{ Bearer: [] }, { Key: [] }],
    };
    const imported = await h.upload(JSON.stringify(doc));
    expect(imported.status).toBe(200);
    const denied = await h.rpc("patchbay.search");
    expect(externalSearchItems(denied.result.structuredContent.items)).toEqual(
      [],
    );
    for (const [securityScheme, credential] of [
      ["Bearer", { type: "bearer", secret: "openapi-bearer-secret-canary" }],
      [
        "Key",
        {
          type: "header",
          headerName: "X-Api-Key",
          secret: "openapi-header-secret-canary",
        },
      ],
    ] as const) {
      const created = await h.request("connections", "POST", {
        name: securityScheme,
        providerName: "Controlled API",
        adapter: "openapi",
        securityScheme,
        endpoint: h.upstream.endpoint,
        network: "internal",
        allowPlaintextCredentials: true,
        protocolVersion: "2026-07-28",
        credential,
      });
      expect(created.status).toBe(200);
      const saved = created.body;
      const upload = await fetch(
        `${installation.url}/api/management/v1/connections/${saved.id}/openapi?revision=${saved.revision}`,
        { method: "PUT", headers: h.headers, body: JSON.stringify(doc) },
      );
      expect(upload.status).toBe(200);
      const group = await h.request(`access-groups/${h.group.id}`);
      const grant = await h.request(
        `access-groups/${h.group.id}/grants/${saved.id}`,
        "PUT",
        { revision: group.body.revision, mode: "all" },
      );
      expect(grant.status).toBe(200);
      const search = await h.rpc("patchbay.search", { connectionId: saved.id });
      const item = search.result.structuredContent.items[0];
      const result = await h.rpc("patchbay.call", {
        connectionId: saved.id,
        toolId: item.toolId,
        definitionFingerprint: item.definitionFingerprint,
        arguments: { path: { id: "answer" } },
      });
      expect(result.result).toBeDefined();
    }
    expect(h.upstream.requests).toHaveLength(2);
    expect(h.upstream.requests[0]?.headers.authorization).toBe(
      "Bearer openapi-bearer-secret-canary",
    );
    expect(h.upstream.requests[0]?.headers["x-api-key"]).toBeUndefined();
    expect(h.upstream.requests[1]?.headers["x-api-key"]).toBe(
      "openapi-header-secret-canary",
    );
    expect(h.upstream.requests[1]?.headers.authorization).toBeUndefined();
    expect(
      h.upstream.requests.every(
        (request) => request.headers.cookie === undefined,
      ),
    ).toBe(true);
    const list = await h.request("connections");
    expect(JSON.stringify(list.body)).not.toContain("secret-canary");
  } finally {
    await h.close();
  }
});

test("authenticated CLI imports bounded raw document files with retained stale-revision guidance", async ({
  installation,
  page,
}) => {
  const h = await openapiHarness(installation, page);
  try {
    const { writeFile } = await import("node:fs/promises");
    const { join } = await import("node:path");
    const { issue } = await import("./management.js");
    const { description } = await import("./openapi.js");
    const credential = await issue(installation.url, h.cookie);
    const path = join(installation.directory, "openapi.json");
    await writeFile(path, JSON.stringify(description(h.upstream.endpoint)));
    const launch = (revision: number) => {
      return installation
        .launch(
          [
            "connection",
            "import-openapi",
            "--url",
            installation.url,
            "--allow-insecure-http",
            "--id",
            h.work().id,
            "--revision",
            String(revision),
            "--document",
            path,
            "--json",
          ],
          false,
          undefined,
          { PATCHBAY_MANAGEMENT_TOKEN: credential.token },
        )
        .result();
    };
    const imported = await launch(h.work().revision);
    expect(imported.code, imported.stderr).toBe(0);
    expect(JSON.parse(imported.stdout)).toMatchObject({
      id: h.work().id,
      adapter: "openapi",
    });
    const stale = await launch(h.work().revision);
    expect(stale.code).toBe(1);
    expect(stale.stderr).toContain("CONNECTION_CHANGED");
    expect(stale.stderr).toContain("Refresh");
    expect(imported.stdout + imported.stderr + stale.stderr).not.toContain(
      credential.token,
    );
    expect(h.upstream.requests).toHaveLength(0);
  } finally {
    await h.close();
  }
});

test("hydrated dashboard configures OpenAPI and retains rejected document input at desktop and mobile", async ({
  installation,
  page,
}, testInfo) => {
  const h = await openapiHarness(installation, page);
  try {
    const { identifier, password } = await import("./management.js");
    const { description } = await import("./openapi.js");
    await page.goto(`${installation.url}/login`);
    await page.getByLabel("Email", { exact: true }).fill(identifier);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page
      .getByRole("link", { name: "Add Connection", exact: true })
      .click();
    await page.getByText("Advanced", { exact: true }).click();
    await page
      .getByRole("link", { name: "Advanced connection setup", exact: true })
      .click();
    await page.getByLabel("Connection type", { exact: true }).click();
    await page
      .getByRole("option", { name: "OpenAPI service", exact: true })
      .click();
    await page
      .getByLabel("Connection name", { exact: true })
      .fill("Browser API");
    await page
      .getByLabel("Provider name", { exact: true })
      .fill("Controlled API");
    await page
      .getByLabel("Service base URL", { exact: true })
      .fill(h.upstream.endpoint);
    await page.getByLabel("Network access", { exact: true }).click();
    await page
      .getByRole("option", { name: "Internal target", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Save Connection", exact: true })
      .click();
    await page.getByRole("link", { name: "Tools", exact: true }).click();
    await page
      .getByRole("link", { name: "Import OpenAPI", exact: true })
      .click();
    const input = page.getByLabel("OpenAPI JSON document", { exact: true });
    await input.fill('{"openapi":"3.1.1","openapi":"3.1.1"}');
    await page
      .getByRole("button", { name: "Apply description", exact: true })
      .click();
    await expect(page.getByRole("alert")).toContainText("Description rejected");
    await expect(input).toHaveValue('{"openapi":"3.1.1","openapi":"3.1.1"}');
    await input.fill(JSON.stringify(description(h.upstream.endpoint), null, 2));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: testInfo.outputPath("t14-openapi-mobile.png"),
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Apply description", exact: true })
      .click();
    await page.getByRole("link", { name: "Tools", exact: true }).click();
    await expect(
      page.getByText('["openapi","GET","/items/{id}"]', { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("link", { name: "Choose operation security", exact: true })
      .click();
    await page
      .getByLabel("Operation security scheme key", { exact: true })
      .fill("");
    await page
      .getByRole("button", { name: "Save operation security", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Refresh tools", exact: true })
      .click();
    await expect(page.getByRole("status")).toContainText("1 supported tools");
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({
      path: testInfo.outputPath("t14-openapi-desktop.png"),
      fullPage: true,
    });
    expect(h.upstream.requests).toHaveLength(0);
  } finally {
    await h.close();
  }
});

test("Owner applies per-operation security choices and explicitly no-auth operations never receive the Connection secret", async ({
  installation,
  page,
}) => {
  const h = await openapiHarness(installation, page);
  try {
    const { description } = await import("./openapi.js");
    const base = description(h.upstream.endpoint);
    const doc = {
      ...base,
      components: {
        securitySchemes: { Auth: { type: "http", scheme: "bearer" } },
      },
      security: [{ Auth: [] }],
      paths: {
        "/items/{id}": {
          ...base.paths["/items/{id}"],
          delete: { ...base.paths["/items/{id}"].get, security: [] },
        },
      },
    };
    const settings = {
      name: "Mixed authentication",
      providerName: "Controlled API",
      adapter: "openapi",
      securityScheme: "Auth",
      endpoint: h.upstream.endpoint,
      network: "internal",
      allowPlaintextCredentials: true,
      protocolVersion: "2026-07-28",
      credential: { type: "bearer", secret: "mixed-secret-canary" },
    };
    const changed = await h.request(`connections/${h.work().id}`, "PATCH", {
      ...settings,
      revision: h.work().revision,
    });
    expect(changed.status).toBe(200);
    const imported = await fetch(
      `${installation.url}/api/management/v1/connections/${h.work().id}/openapi?revision=${changed.body.revision}`,
      { method: "PUT", headers: h.headers, body: JSON.stringify(doc) },
    );
    expect(imported.status).toBe(200);
    const applied = await imported.json();
    const configured = await h.request(`connections/${h.work().id}`, "PATCH", {
      ...settings,
      credential: { type: "bearer" },
      revision: applied.revision,
      securitySelections: { '["openapi","DELETE","/items/{id}"]': "" },
    });
    expect(configured.status, JSON.stringify(configured.body)).toBe(200);
    const searched = await h.rpc("patchbay.search");
    const items = externalSearchItems(searched.result.structuredContent.items);
    expect(items).toHaveLength(2);
    for (const item of items) {
      const result = await h.call(item);
      expect(result.result).toBeDefined();
    }
    expect(h.upstream.requests).toHaveLength(2);
    expect(
      h.upstream.requests.find((request) => request.method === "DELETE")
        ?.headers.authorization,
    ).toBeUndefined();
    expect(
      h.upstream.requests.find((request) => request.method === "GET")?.headers
        .authorization,
    ).toBe("Bearer mixed-secret-canary");
  } finally {
    await h.close();
  }
});

test("OpenAPI descriptions cannot change target authority or hide unsupported sibling operations", async ({
  installation,
  page,
}) => {
  const h = await openapiHarness(installation, page);
  try {
    const { description } = await import("./openapi.js");
    const base = description(h.upstream.endpoint);
    const foreign = await h.upload(
      JSON.stringify({
        ...base,
        servers: [{ url: "https://unapproved.example/api" }],
      }),
    );
    expect(foreign.status).toBe(400);
    const operation = base.paths["/items/{id}"].get;
    const document = {
      ...base,
      paths: {
        ...base.paths,
        "/unsafe": {
          get: {
            ...operation,
            parameters: [],
            servers: [{ url: "https://unapproved.example" }],
          },
        },
        "/pattern": {
          post: {
            parameters: [],
            requestBody: {
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    patternProperties: { "^a": { type: "string" } },
                  },
                },
              },
            },
            responses: operation.responses,
          },
        },
      },
    };
    const imported = await h.upload(JSON.stringify(document));
    expect(imported.status).toBe(200);
    const inspected = await h.request(`connections/${h.work().id}`);
    expect(
      inspected.body.tools.filter(
        (tool: { available: boolean }) => tool.available,
      ),
    ).toHaveLength(1);
    expect(
      inspected.body.tools.filter(
        (tool: { available: boolean }) => !tool.available,
      ),
    ).toHaveLength(2);
    const currentItem = await h.item();
    const result = await h.call(currentItem);
    expect(result.result).toBeDefined();
    expect(h.upstream.requests).toHaveLength(1);
  } finally {
    await h.close();
  }
});

test("changed parameter descriptions invalidate Selected approvals and preserve tool identities and blocks", async ({
  installation,
  page,
}) => {
  const h = await openapiHarness(installation, page);
  try {
    const original = await h.item();
    let group = await h.request(`access-groups/${h.group.id}`);
    const mode = await h.request(
      `access-groups/${h.group.id}/grants/${h.work().id}`,
      "PUT",
      { revision: group.body.revision, mode: "selected" },
    );
    expect(mode.status).toBe(200);
    const policyPath = `access-groups/${h.group.id}/grants/${h.work().id}/tools`;
    const inventory = await h.request(policyPath);
    const tool = inventory.body.tools[0];
    const selected = await h.request(`${policyPath}/${tool.id}`, "PUT", {
      revision: inventory.body.revision,
      definitionFingerprint: tool.fingerprint,
      observationRevision: tool.observationRevision,
      selected: true,
    });
    expect(selected.status).toBe(200);
    const allowed = await h.call(original);
    expect(allowed.result).toBeDefined();
    const { description } = await import("./openapi.js");
    const base = description(h.upstream.endpoint);
    const operation = base.paths["/items/{id}"].get;
    const changed = {
      ...base,
      paths: {
        "/items/{id}": {
          get: {
            ...operation,
            parameters: [
              {
                ...operation.parameters[0],
                description: "A newly reviewed resource boundary",
              },
            ],
          },
        },
      },
    };
    const imported = await h.upload(JSON.stringify(changed));
    expect(imported.status).toBe(200);
    const denied = await h.call(original);
    expect(denied.error?.data.code).toBe("TOOL_UNAVAILABLE");
    expect(h.upstream.requests).toHaveLength(1);
    const current = await h.request(policyPath);
    expect(current.body.tools[0].id).toBe(original.toolId);
    expect(current.body.tools[0].fingerprint).not.toBe(
      original.definitionFingerprint,
    );
    group = await h.request(`access-groups/${h.group.id}`);
    const all = await h.request(
      `access-groups/${h.group.id}/grants/${h.work().id}`,
      "PUT",
      { revision: group.body.revision, mode: "all" },
    );
    expect(all.status).toBe(200);
    const stale = await h.call(original);
    expect(stale.error?.data.code).toBe("TOOL_DEFINITION_CHANGED");
  } finally {
    await h.close();
  }
});

test("OpenAPI exact status precedes ranges and default; JSON, plaintext, empty 204 and safe failures preserve one attempt", async ({
  installation,
  page,
}) => {
  const h = await openapiHarness(installation, page);
  try {
    const { description } = await import("./openapi.js");
    const base = description(h.upstream.endpoint);
    const op = base.paths["/items/{id}"].get;
    const responses = {
      ...op.responses,
      "2XX": {
        description: "Array",
        content: {
          "application/json": {
            schema: { type: "array", items: { type: "integer" } },
          },
        },
      },
      "204": { description: "Empty" },
      default: {
        description: "Plain",
        content: { "text/plain": { schema: { type: "string" } } },
      },
    };
    const imported = await h.upload(
      JSON.stringify({
        ...base,
        paths: { "/items/{id}": { get: { ...op, responses } } },
      }),
    );
    expect(imported.status).toBe(200);
    const item = await h.item();
    for (const [status, media, body, code] of [
      [
        200,
        "application/json",
        '{"id":"answer","value":"useful-result-canary"}',
        null,
      ],
      [201, "application/json; charset=utf-8", "[1,2]", null],
      [204, "application/json", "", null],
      [
        200,
        "text/plain",
        "response-error-secret-canary",
        "UPSTREAM_INVALID_RESULT",
      ],
      [200, "application/json", "[1,2]", "UPSTREAM_INVALID_RESULT"],
      [
        200,
        "application/json",
        "{broken-response-error-secret-canary",
        "UPSTREAM_INVALID_RESULT",
      ],
      [
        202,
        "application/xml",
        "response-error-secret-canary",
        "UPSTREAM_INVALID_RESULT",
      ],
      [
        400,
        "text/plain",
        "response-error-secret-canary",
        "UPSTREAM_UNAVAILABLE",
      ],
      [
        429,
        "text/plain",
        "response-error-secret-canary",
        "UPSTREAM_RATE_LIMITED",
      ],
      [302, "text/plain", "response-error-secret-canary", "UPSTREAM_REDIRECT"],
    ] as const) {
      Object.assign(h.upstream.controls, { status, media, body });
      const before = h.upstream.requests.length;
      const result = await h.call(item);
      expect(h.upstream.requests).toHaveLength(before + 1);
      if (code) {
        expect(result.error?.data).toMatchObject({
          code,
          mayHaveExecuted: true,
        });
        expect(JSON.stringify(result)).not.toContain("secret-canary");
      } else if (status === 204) {
        expect(result.result.content).toEqual([]);
      } else if (status === 201) {
        expect(result.result.structuredContent).toEqual({ result: [1, 2] });
      } else {
        expect(result.result.structuredContent.value).toBe(
          "useful-result-canary",
        );
      }
    }
    const plain = await h.upload(
      JSON.stringify({
        ...base,
        paths: {
          "/items/{id}": {
            get: { ...op, responses: { default: responses.default } },
          },
        },
      }),
    );
    expect(plain.status).toBe(200);
    Object.assign(h.upstream.controls, {
      status: 200,
      media: "text/plain",
      body: "useful plaintext",
    });
    const plaintextItem = await h.item();
    const text = await h.call(plaintextItem);
    expect(text.result.content).toEqual([
      { type: "text", text: "useful plaintext" },
    ]);
    Object.assign(h.upstream.controls, {
      status: 401,
      body: "auth-error-secret-canary",
    });
    const current = await h.item();
    const rejected = await h.call(current);
    expect(rejected.error?.data).toMatchObject({
      code: "CONNECTION_REAUTH_REQUIRED",
      mayHaveExecuted: true,
    });
    const requestCount = h.upstream.requests.length;
    const again = await h.call(current);
    expect(again.error?.data.code).toBe("CONNECTION_REAUTH_REQUIRED");
    expect(h.upstream.requests).toHaveLength(requestCount);
    expect(JSON.stringify(rejected)).not.toContain("secret-canary");
    const activity = await h.request("activity");
    expect(JSON.stringify(activity.body)).not.toMatch(
      /useful-result-canary|response-error-secret-canary|response-cookie-secret-canary/,
    );
  } finally {
    await h.close();
  }
});

test("OpenAPI raw intake and schema work are bounded independently of ordinary management requests", async ({
  installation,
  page,
}) => {
  const h = await openapiHarness(installation, page);
  try {
    const { description } = await import("./openapi.js");
    const base = description(h.upstream.endpoint);
    const raw = `${JSON.stringify(base)}${" ".repeat(20_000)}`;
    const large = await h.upload(raw);
    expect(large.status).toBe(200);
    const ordinary = await h.request("connections", "POST", {
      padding: "x".repeat(20_000),
    });
    expect(ordinary.status).toBe(413);
    const oversized = await h.upload(
      `${JSON.stringify(base)}${" ".repeat(4 * 1024 * 1024)}`,
    );
    expect(oversized.status).toBe(413);
    const utf8 = await fetch(
      `${installation.url}/api/management/v1/connections/${h.work().id}/openapi?revision=${h.work().revision}`,
      {
        method: "PUT",
        headers: h.headers,
        body: Buffer.from([0x7b, 0xc0, 0xaf, 0x7d]),
      },
    );
    expect(utf8.status).toBe(400);
    const op = base.paths["/items/{id}"].get;
    for (const schema of [
      { $ref: "https://unapproved.example/schema" },
      { $ref: "#/components/schemas/Cycle" },
      { type: "object", patternProperties: { "^a": { type: "string" } } },
      Object.fromEntries([
        ["type", "string"],
        ["__proto__", { pattern: ".*" }],
      ]),
      { anyOf: Array.from({ length: 17 }, () => ({ type: "string" })) },
      { type: "string", description: "x".repeat(270_000) },
    ]) {
      const doc = {
        ...base,
        components: {
          schemas: { Cycle: { $ref: "#/components/schemas/Cycle" } },
        },
        paths: {
          ...base.paths,
          "/unsupported": {
            post: {
              requestBody: { content: { "application/json": { schema } } },
              responses: op.responses,
            },
          },
        },
      };
      const imported = await h.upload(JSON.stringify(doc));
      expect(imported.status).toBe(200);
      const inspected = await h.request(`connections/${h.work().id}`);
      expect(
        inspected.body.tools.find(
          (tool: { name: string }) =>
            tool.name === '["openapi","POST","/unsupported"]',
        ),
      ).toMatchObject({ available: false, fingerprint: null });
      const ready = await fetch(`${installation.url}/health/ready`);
      expect(ready.status).toBe(200);
    }
    const unknown = await h.call({
      toolId: "11111111-1111-4111-8111-111111111111",
      definitionFingerprint: `sha256:${"0".repeat(64)}`,
    });
    expect(unknown.error?.data.code).toBe("TOOL_UNAVAILABLE");
    expect(h.upstream.requests).toHaveLength(0);
  } finally {
    await h.close();
  }
});

test("OpenAPI dispatched-first work finishes once after grant removal while Read-only requires Owner classification", async ({
  installation,
  page,
}) => {
  const h = await openapiHarness(installation, page);
  try {
    const item = await h.item();
    let group = await h.request(`access-groups/${h.group.id}`);
    const mode = await h.request(
      `access-groups/${h.group.id}/grants/${h.work().id}`,
      "PUT",
      { revision: group.body.revision, mode: "read-only" },
    );
    expect(mode.status).toBe(200);
    const denied = await h.call(item);
    expect(denied.error?.data.code).toBe("TOOL_UNAVAILABLE");
    const inventory = await h.request(
      `access-groups/${h.group.id}/grants/${h.work().id}/tools`,
    );
    const tool = inventory.body.tools[0];
    const classified = await h.request(
      `connections/${h.work().id}/tools/${tool.id}/classification`,
      "PUT",
      {
        definitionFingerprint: tool.fingerprint,
        observationRevision: tool.observationRevision,
        classificationRevision: tool.classificationRevision,
        classification: "read-only",
      },
    );
    expect(classified.status).toBe(200);
    h.upstream.controls.hold = true;
    const pending = h.call(item);
    await expect.poll(() => h.upstream.requests.length).toBe(1);
    group = await h.request(`access-groups/${h.group.id}`);
    const removed = await h.request(
      `access-groups/${h.group.id}/grants/${h.work().id}`,
      "DELETE",
      { revision: group.body.revision },
    );
    expect(removed.status).toBe(200);
    h.upstream.release();
    const completed = await pending;
    expect(completed.result.structuredContent.value).toBe(
      "useful-result-canary",
    );
    const later = await h.call(item);
    expect(later.error?.data.code).toBe("TOOL_UNAVAILABLE");
    expect(h.upstream.requests).toHaveLength(1);
  } finally {
    await h.close();
  }
});

for (const mutation of [
  "grant",
  "block",
  "remove",
  "revoke",
  "reset",
] as const) {
  test(`OpenAPI final DNS rechecks acknowledged ${mutation} before native request`, async ({
    installation,
    page,
  }) => {
    const h = await openapiHarness(installation, page);
    const { readFile, writeFile, rm } = await import("node:fs/promises");
    const { join } = await import("node:path");
    const hold = join(installation.directory, "openapi-dns-hold");
    const entered = join(installation.directory, "openapi-dns-entered");
    try {
      const endpoint = h.upstream.endpoint.replace(
        "127.0.0.1",
        "patchbay-openapi.test",
      );
      const updated = await h.request(`connections/${h.work().id}`, "PATCH", {
        adapter: "openapi",
        name: "DNS",
        providerName: "Controlled API",
        endpoint,
        network: "internal",
        allowPlaintextCredentials: false,
        protocolVersion: "2026-07-28",
        credential: { type: "none" },
        revision: h.work().revision,
      });
      expect(updated.status).toBe(200);
      const { description } = await import("./openapi.js");
      const imported = await fetch(
        `${installation.url}/api/management/v1/connections/${h.work().id}/openapi?revision=${updated.body.revision}`,
        {
          method: "PUT",
          headers: h.headers,
          body: JSON.stringify(description(endpoint)),
        },
      );
      expect(imported.status).toBe(200);
      await h.server.stop();
      const loader = join(installation.directory, "openapi-dns.mjs");
      await writeFile(
        loader,
        `import dns from "node:dns/promises";\nimport { existsSync, writeFileSync } from "node:fs";\nimport { syncBuiltinESMExports } from "node:module";\nimport { setTimeout } from "node:timers/promises";\nconst original = dns.lookup;\ndns.lookup = async (hostname, options) => { if (hostname !== "patchbay-openapi.test") { return original(hostname, options); } writeFileSync(${JSON.stringify(entered)}, "entered"); while (existsSync(${JSON.stringify(hold)})) { await setTimeout(10); } return [{ address: "127.0.0.1", family: 4 }]; };\nsyncBuiltinESMExports();`,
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
      const item = await h.item();
      await writeFile(hold, "hold");
      const pending = h.call(item);
      await expect
        .poll(async () => {
          const [error, bytes] = await tryCatch(() =>
            readFile(entered, "utf8"),
          );
          if (error) {
            if (!("code" in error) || error.code !== "ENOENT") {
              throw error;
            }
            return "";
          }
          return bytes;
        })
        .toBe("entered");
      let changed: Awaited<ReturnType<typeof h.request>>;
      const current = await h.request(`access-groups/${h.group.id}`);
      if (mutation === "grant") {
        changed = await h.request(
          `access-groups/${h.group.id}/grants/${h.work().id}`,
          "DELETE",
          { revision: current.body.revision },
        );
      } else if (mutation === "block") {
        const policy = await h.request(
          `access-groups/${h.group.id}/grants/${h.work().id}/tools`,
        );
        const tool = policy.body.tools[0];
        changed = await h.request(
          `access-groups/${h.group.id}/grants/${h.work().id}/tools/${tool.id}`,
          "PUT",
          {
            revision: policy.body.revision,
            definitionFingerprint: tool.fingerprint,
            observationRevision: tool.observationRevision,
            blocked: true,
          },
        );
      } else if (mutation === "remove") {
        const connection = await h.request(`connections/${h.work().id}`);
        changed = await h.request(`connections/${h.work().id}`, "DELETE", {
          revision: connection.body.revision,
        });
      } else if (mutation === "reset") {
        const { password } = await import("./management.js");
        changed = await h.request(
          `access-groups/${h.group.id}/access/reset`,
          "POST",
          {
            currentPassword: password,
            revision: current.body.revision,
            generation: current.body.generation,
          },
        );
      } else {
        const authorizations = await h.authorizations(h.group.id);
        changed = await h.request(
          `access-groups/${h.group.id}/authorizations/${authorizations[0]?.id}`,
          "DELETE",
        );
      }
      expect(changed.status, JSON.stringify(changed.body)).toBe(200);
      await rm(hold, { force: true });
      const denied = await pending;
      expect(denied.error?.data.code).toBe("TOOL_UNAVAILABLE");
      expect(h.upstream.requests).toHaveLength(0);
    } finally {
      await rm(hold, { force: true });
      await h.close();
    }
  });
}

test("OpenAPI wire/decoded limits, cancellation and five-second shutdown abort upstream work without retries", async ({
  installation,
  page,
}) => {
  const h = await openapiHarness(installation, page);
  const { tryCatch } = await import("@patchbay/utils");
  try {
    const item = await h.item();
    for (const encoding of ["", "gzip"]) {
      Object.assign(h.upstream.controls, {
        encoding,
        body: JSON.stringify({
          id: "answer",
          value: "x".repeat(4 * 1024 * 1024),
        }),
      });
      const count = h.upstream.requests.length;
      const failed = await h.call(item);
      expect(failed.error?.data).toMatchObject({
        code: "UPSTREAM_TOO_LARGE",
        mayHaveExecuted: true,
      });
      expect(h.upstream.requests).toHaveLength(count + 1);
    }
    Object.assign(h.upstream.controls, {
      encoding: "",
      body: '{"id":"answer","value":"useful"}',
      hold: true,
    });
    const before = h.upstream.requests.length;
    const abort = new AbortController();
    const pending = tryCatch(() => {
      return fetch(h.group.resource, {
        method: "POST",
        signal: abort.signal,
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          Authorization: `Bearer ${h.tokens.access_token}`,
          "MCP-Protocol-Version": "2025-06-18",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 30,
          method: "tools/call",
          params: {
            name: "patchbay.call",
            arguments: {
              connectionId: h.work().id,
              toolId: item.toolId,
              definitionFingerprint: item.definitionFingerprint,
              arguments: { path: { id: "answer" } },
            },
          },
        }),
      });
    });
    await expect.poll(() => h.upstream.requests.length).toBe(before + 1);
    const aborted = h.upstream.aborted();
    abort.abort();
    await pending;
    await expect.poll(() => h.upstream.aborted()).toBe(aborted + 1);
    h.upstream.controls.hold = false;
    h.upstream.release();
    const normal = await h.call(item);
    expect(normal.result).toBeDefined();
    h.upstream.controls.hold = true;
    const count = h.upstream.requests.length;
    const stopping = tryCatch(() => h.call(item));
    await expect.poll(() => h.upstream.requests.length).toBe(count + 1);
    const started = Date.now();
    await h.server.stop();
    expect(Date.now() - started).toBeLessThan(6500);
    await stopping;
    expect(h.upstream.requests).toHaveLength(count + 1);
  } finally {
    h.upstream.release();
    await h.close();
  }
});

test("concurrent adversarial OpenAPI expansion keeps readiness responsive and rejects overflow instead of queuing", async ({
  installation,
  page,
}) => {
  const h = await openapiHarness(installation, page);
  try {
    const { description } = await import("./openapi.js");
    const base = description(h.upstream.endpoint);
    const schemas: Record<string, unknown> = { S0: { type: "string" } };
    for (let depth = 1; depth <= 14; depth += 1) {
      schemas[`S${depth}`] = {
        allOf: [
          { $ref: `#/components/schemas/S${depth - 1}` },
          { $ref: `#/components/schemas/S${depth - 1}` },
        ],
      };
    }
    const doc = JSON.stringify({
      ...base,
      components: { schemas },
      paths: {
        ...base.paths,
        "/large": {
          post: {
            requestBody: {
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/S14" },
                },
              },
            },
            responses: base.paths["/items/{id}"].get.responses,
          },
        },
      },
    });
    const attempts = Array.from({ length: 8 }, () => h.upload(doc));
    const started = Date.now();
    const ready = await fetch(`${installation.url}/health/ready`);
    expect(ready.status).toBe(200);
    expect(Date.now() - started).toBeLessThan(1000);
    const results = await Promise.all(attempts);
    expect(
      results.some((result) => result.body.error?.code === "SERVER_BUSY"),
    ).toBe(true);
    expect(results.filter((result) => result.status === 200)).toHaveLength(1);
    expect(h.upstream.requests).toHaveLength(0);
  } finally {
    await h.close();
  }
});

test("OpenAPI credentials, identities and consumer authority survive restart and local Owner recovery", async ({
  installation,
  page,
}) => {
  const h = await openapiHarness(installation, page);
  try {
    const { description } = await import("./openapi.js");
    const base = description(h.upstream.endpoint);
    const edited = await h.request(`connections/${h.work().id}`, "PATCH", {
      name: "Persisted API",
      providerName: "Controlled API",
      adapter: "openapi",
      securityScheme: "Auth",
      endpoint: h.upstream.endpoint,
      network: "internal",
      allowPlaintextCredentials: true,
      protocolVersion: "2026-07-28",
      credential: { type: "bearer", secret: "restart-openapi-secret-canary" },
      revision: h.work().revision,
    });
    expect(edited.status).toBe(200);
    const upload = await fetch(
      `${installation.url}/api/management/v1/connections/${h.work().id}/openapi?revision=${edited.body.revision}`,
      {
        method: "PUT",
        headers: h.headers,
        body: JSON.stringify({
          ...base,
          components: {
            securitySchemes: { Auth: { type: "http", scheme: "bearer" } },
          },
          security: [{ Auth: [] }],
        }),
      },
    );
    expect(upload.status).toBe(200);
    const item = await h.item();
    const first = await h.call(item);
    expect(first.result).toBeDefined();
    await h.server.stop();
    let server = h.serve();
    await server.ready();
    const second = await h.call(item);
    expect(second.result).toBeDefined();
    await server.stop();
    const recovered = await installation
      .launch(
        [
          "owner",
          "recover",
          "--data-dir",
          installation.dataDir,
          "--identifier",
          "recovered-openapi@example.test",
          "--yes",
          "--password-stdin",
          "--json",
        ],
        false,
        "new-openapi-owner-password",
      )
      .result();
    expect(recovered.code, recovered.stderr).toBe(0);
    server = h.serve();
    await server.ready();
    const oldOwner = await fetch(
      `${installation.url}/api/management/v1/connections`,
      { headers: h.headers },
    );
    expect(oldOwner.status).toBe(401);
    const third = await h.call(item);
    expect(third.result).toBeDefined();
    expect(h.upstream.requests).toHaveLength(3);
    expect(
      h.upstream.requests.every((request) => {
        return (
          request.headers.authorization ===
            "Bearer restart-openapi-secret-canary" &&
          request.headers.cookie === undefined
        );
      }),
    ).toBe(true);
    await server.stop();
    const logs = await server.result();
    expect(logs.stdout + logs.stderr).not.toContain("secret-canary");
  } finally {
    await h.close();
  }
});

test("OpenAPI imports use private remote profiles and the password-authenticated stopped CLI", async ({
  installation,
  page,
}) => {
  const h = await openapiHarness(installation, page);
  try {
    const { issue, password } = await import("./management.js");
    const { description } = await import("./openapi.js");
    const { writeFile } = await import("node:fs/promises");
    const { join } = await import("node:path");
    const credential = await issue(installation.url, h.cookie);
    const directory = join(installation.directory, "management-profiles");
    const enrolled = await installation
      .launch(
        [
          "auth",
          "login",
          "--url",
          installation.url,
          "--allow-insecure-http",
          "--profile",
          "openapi",
          "--cli-dir",
          directory,
          "--token-stdin",
          "--json",
        ],
        false,
        credential.token,
      )
      .result();
    expect(enrolled.code, enrolled.stderr).toBe(0);
    const path = join(installation.directory, "large-openapi.json");
    await writeFile(
      path,
      `${JSON.stringify(description(h.upstream.endpoint))}${" ".repeat(20_000)}`,
    );
    const online = await installation
      .launch([
        "connection",
        "import-openapi",
        "--profile",
        "openapi",
        "--cli-dir",
        directory,
        "--id",
        h.work().id,
        "--revision",
        String(h.work().revision),
        "--document",
        path,
        "--json",
      ])
      .result();
    expect(online.code, online.stderr).toBe(0);
    const summary = JSON.parse(online.stdout);
    await h.server.stop();
    const stopped = await installation
      .launch(
        [
          "connection",
          "import-openapi",
          "--data-dir",
          installation.dataDir,
          "--input-stdin",
          "--id",
          h.work().id,
          "--revision",
          String(summary.revision),
          "--document",
          path,
          "--json",
        ],
        false,
        JSON.stringify({ password }),
      )
      .result();
    expect(stopped.code, stopped.stderr).toBe(0);
    expect(JSON.parse(stopped.stdout).revision).toBe(summary.revision + 1);
    expect(online.stdout + stopped.stdout).not.toContain(credential.token);
    expect(h.upstream.requests).toHaveLength(0);
  } finally {
    await h.close();
  }
});

test("OpenAPI exact path identities longer than remote MCP names remain callable", async ({
  installation,
  page,
}) => {
  const h = await openapiHarness(installation, page);
  try {
    const { description } = await import("./openapi.js");
    const base = description(h.upstream.endpoint);
    const path = `/${"long-path".repeat(20)}`;
    const imported = await h.upload(
      JSON.stringify({
        ...base,
        paths: {
          [path]: {
            get: { responses: base.paths["/items/{id}"].get.responses },
          },
        },
      }),
    );
    expect(imported.status).toBe(200);
    const item = await h.item();
    expect(item.toolName).toBe(JSON.stringify(["openapi", "GET", path]));
    const result = await h.call(item, {});
    expect(result.result, JSON.stringify(result)).toBeDefined();
    expect(h.upstream.requests[0]?.url).toBe(`/api/v1${path}`);
  } finally {
    await h.close();
  }
});

test("OpenAPI malformed required flags cannot weaken declared operation constraints", async ({
  installation,
  page,
}) => {
  const h = await openapiHarness(installation, page);
  try {
    const { description } = await import("./openapi.js");
    const base = description(h.upstream.endpoint);
    const op = base.paths["/items/{id}"].get;
    const imported = await h.upload(
      JSON.stringify({
        ...base,
        paths: {
          ...base.paths,
          "/invalid": {
            post: {
              parameters: [
                {
                  name: "mandatory",
                  in: "query",
                  required: "true",
                  schema: { type: "string" },
                },
              ],
              responses: op.responses,
            },
          },
        },
      }),
    );
    expect(imported.status).toBe(200);
    const inspected = await h.request(`connections/${h.work().id}`);
    expect(
      inspected.body.tools.find(
        (tool: { name: string }) =>
          tool.name === '["openapi","POST","/invalid"]',
      ),
    ).toMatchObject({ available: false, fingerprint: null });
    expect(h.upstream.requests).toHaveLength(0);
  } finally {
    await h.close();
  }
});

test("modern MCP preserves natural OpenAPI scalar, null and array JSON values without fetching links", async ({
  installation,
  page,
}) => {
  const h = await openapiHarness(installation, page);
  const { Client, StreamableHTTPClientTransport } = await import(
    "@modelcontextprotocol/client"
  );
  const client = new Client(
    { name: "Modern OpenAPI fixture", version: "1" },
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
    const { description } = await import("./openapi.js");
    const base = description(h.upstream.endpoint);
    const op = base.paths["/items/{id}"].get;
    const imported = await h.upload(
      JSON.stringify({
        ...base,
        paths: {
          "/items/{id}": {
            get: {
              ...op,
              responses: {
                "200": {
                  description: "Any JSON",
                  content: { "application/vnd.fixture+json": { schema: true } },
                },
              },
            },
          },
        },
      }),
    );
    expect(imported.status).toBe(200);
    const item = await h.item();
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
    for (const value of [
      null,
      7,
      false,
      ["invoice"],
      { link: "https://unapproved.example/private" },
    ]) {
      Object.assign(h.upstream.controls, {
        media: "application/vnd.fixture+json",
        body: JSON.stringify(value),
      });
      const result = await client.callTool({
        name: "patchbay.call",
        arguments: {
          connectionId: h.work().id,
          toolId: item.toolId,
          definitionFingerprint: item.definitionFingerprint,
          arguments: { path: { id: "answer" } },
        },
      });
      expect(result.structuredContent).toEqual(value);
    }
    expect(h.upstream.requests).toHaveLength(5);
  } finally {
    await client.close();
    await h.close();
  }
});

test("consumer describes the current OpenAPI output schema and exact response alternatives", async ({
  installation,
  page,
}) => {
  const h = await openapiHarness(installation, page);
  try {
    const item = await h.item();
    const described = await h.rpc("patchbay.describe", {
      connectionId: h.work().id,
      toolId: item.toolId,
    });
    expect(described.result.structuredContent.outputSchema).toMatchObject({
      type: "object",
      required: ["id", "value"],
    });
    expect(described.result.structuredContent.responseSchemas).toEqual([
      {
        status: "200",
        media: "application/json",
        schema: expect.objectContaining({ type: "object" }),
      },
    ]);
    expect(h.upstream.requests).toHaveLength(0);
  } finally {
    await h.close();
  }
});

test("OpenAPI assembled path segments cannot normalize into an undeclared route", async ({
  installation,
  page,
}) => {
  const h = await openapiHarness(installation, page);
  try {
    const { description } = await import("./openapi.js");
    const base = description(h.upstream.endpoint);
    const template = "/allowed/..{suffix}/admin";
    const imported = await h.upload(
      JSON.stringify({
        ...base,
        paths: {
          [template]: {
            get: {
              parameters: [
                {
                  in: "path",
                  name: "suffix",
                  required: true,
                  schema: { type: "string" },
                },
              ],
              responses: base.paths["/items/{id}"].get.responses,
            },
          },
        },
      }),
    );
    expect(imported.status).toBe(200);
    const item = await h.item();
    const denied = await h.call(item, { path: { suffix: "" } });
    expect(denied.error?.data.code).toBe("INPUT_INVALID");
    expect(h.upstream.requests).toHaveLength(0);
    const allowed = await h.call(item, { path: { suffix: "safe" } });
    expect(allowed.result, JSON.stringify(allowed)).toBeDefined();
    expect(h.upstream.requests[0]?.url).toBe("/api/v1/allowed/..safe/admin");
  } finally {
    await h.close();
  }
});

test("OpenAPI explicit null security never inherits or falls back to no auth", async ({
  installation,
  page,
}) => {
  const h = await openapiHarness(installation, page);
  try {
    const { description } = await import("./openapi.js");
    const base = description(h.upstream.endpoint);
    const op = base.paths["/items/{id}"].get;
    for (const security of [
      { security: null },
      { paths: { "/items/{id}": { get: { ...op, security: null } } } },
    ]) {
      const imported = await h.upload(JSON.stringify({ ...base, ...security }));
      expect(imported.status).toBe(200);
      const inspected = await h.request(`connections/${h.work().id}`);
      expect(inspected.body.tools[0]).toMatchObject({
        available: false,
        fingerprint: null,
      });
      const search = await h.rpc("patchbay.search");
      expect(
        externalSearchItems(search.result.structuredContent.items),
      ).toEqual([]);
    }
    expect(h.upstream.requests).toHaveLength(0);
  } finally {
    await h.close();
  }
});

test("OpenAPI unconstrained JSON results reject numeric overflow without changing it to null", async ({
  installation,
  page,
}) => {
  const h = await openapiHarness(installation, page);
  try {
    const { description } = await import("./openapi.js");
    const base = description(h.upstream.endpoint);
    const op = base.paths["/items/{id}"].get;
    const imported = await h.upload(
      JSON.stringify({
        ...base,
        paths: {
          "/items/{id}": {
            get: {
              ...op,
              responses: {
                "200": {
                  description: "Any JSON",
                  content: { "application/json": { schema: true } },
                },
              },
            },
          },
        },
      }),
    );
    expect(imported.status).toBe(200);
    const item = await h.item();
    for (const body of [
      "1e999",
      "-1e999",
      "[1e999]",
      '{"nested":[{"number":1e999,"secret":"overflow-secret-canary"}]}',
    ]) {
      h.upstream.controls.body = body;
      const before = h.upstream.requests.length;
      const rejected = await h.call(item);
      expect(rejected.error?.data).toMatchObject({
        code: "UPSTREAM_INVALID_RESULT",
        mayHaveExecuted: true,
      });
      expect(rejected.result).toBeUndefined();
      expect(JSON.stringify(rejected)).not.toContain("overflow-secret-canary");
      expect(h.upstream.requests).toHaveLength(before + 1);
    }
  } finally {
    await h.close();
  }
});
