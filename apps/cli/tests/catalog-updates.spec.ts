import { catalogHarness, definition } from "./catalog.js";
import { expect, test } from "./installation.js";
import { upstreamFixture } from "./upstream.js";

test("provider update drafts retain original authority after a concurrent edit and background refresh", async ({
  installation,
  page,
}) => {
  const app = await catalogHarness(installation);
  const upstream = await upstreamFixture();
  try {
    app.source.snapshot(42, [definition("notes", 2, upstream.endpoint)]);
    expect((await app.refresh()).status).toBe(200);
    const catalog = await app.request();
    const provider = catalog.body.providers.find(
      (item: { providerId: string }) => item.providerId === "notes",
    );
    const input = {
      origin: provider.origin,
      providerId: provider.providerId,
      revision: provider.revision,
      digest: provider.digest,
      setupId: "remote",
      network: "internal",
      allowPlaintextCredentials: false,
      acknowledgeStale: false,
      account: "Work account",
      resource: "Work notes",
      name: "Work",
    };
    const preview = await app.request("/create/preview", input);
    expect(preview.status).toBe(200);
    const created = await app.request("/create", {
      ...input,
      confirmation: preview.body.confirmation,
    });
    expect(created.status).toBe(200);
    const connection = created.body;
    app.source.snapshot(43, [definition("notes", 3, upstream.endpoint)]);
    expect((await app.refresh()).status).toBe(200);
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
    await page.goto(`${installation.url}/connections/${connection.id}/update`);
    const name = page.getByLabel("Connection name", { exact: true });
    await name.fill("Retained provider draft");
    const changed = await fetch(
      `${installation.url}/api/management/v1/connections/${connection.id}`,
      {
        method: "PATCH",
        headers: app.headers,
        body: JSON.stringify({
          adapter: connection.adapter,
          name: "Concurrent account",
          providerName: connection.providerName,
          endpoint: connection.endpoint,
          network: connection.network,
          allowPlaintextCredentials: connection.allowPlaintextCredentials,
          protocolVersion: connection.protocolVersion,
          securityScheme: connection.securityScheme,
          securitySelections: connection.securitySelections,
          credential: { type: "none" },
          revision: connection.revision,
        }),
      },
    );
    expect(changed.status).toBe(200);
    await page.evaluate(() =>
      window.dispatchEvent(new Event("visibilitychange")),
    );
    await expect(
      page.getByText("Concurrent account", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Review exact update", exact: true })
      .click();
    await expect(page.getByRole("alert")).toContainText("changed");
    await expect(name).toHaveValue("Retained provider draft");
    expect(upstream.calls).toHaveLength(0);
  } finally {
    await app.close();
    await upstream.close();
  }
});

test("Owner prepares an exact endpoint update with fresh credentials and applies Work only", async ({
  installation,
  page,
}, testInfo) => {
  const app = await catalogHarness(installation);
  const old = await upstreamFixture();
  const next = await upstreamFixture();
  try {
    const original = {
      ...definition("notes", 2, old.endpoint),
      setups: [
        {
          ...definition().setups[0],
          target: { url: old.endpoint, protocolVersion: "2026-07-28" },
          authentication: { type: "bearer" },
        },
      ],
    };
    app.source.snapshot(42, [original]);
    const catalogRefreshResult = await app.refresh();
    expect(catalogRefreshResult.status).toBe(200);
    const selectedResponse = await app.request();
    const selected = selectedResponse.body.providers.find(
      (p: { providerId: string }) => p.providerId === "notes",
    );
    const selection = {
      origin: selected.origin,
      providerId: "notes",
      revision: selected.revision,
      digest: selected.digest,
      setupId: "remote",
      network: "internal",
      allowPlaintextCredentials: true,
      acknowledgeStale: false,
      account: "Unverified Work",
      resource: "Work notes",
    };
    async function create(name: string, secret: string) {
      const input = { ...selection, name, secret };
      const preview = await app.request("/create/preview", input);
      const result = await app.request("/create", {
        ...input,
        confirmation: preview.body.confirmation,
      });
      expect(result.status).toBe(200);
      return result.body;
    }
    const work = await create("Work", "work-old-secret-canary");
    const personal = await create("Private", "private-secret-canary");
    const connectionRequest = async (
      id: string,
      suffix = "",
      input?: unknown,
    ) => {
      const response = await fetch(
        `${installation.url}/api/management/v1/connections/${id}${suffix}`,
        {
          method: input === undefined ? "GET" : "POST",
          headers: app.headers,
          ...(input === undefined ? {} : { body: JSON.stringify(input) }),
        },
      );
      const responseBody = await response.json();
      return { status: response.status, body: responseBody };
    };
    const initialWorkProbe = await connectionRequest(work.id, "/probe", {});
    expect(initialWorkProbe.status).toBe(200);
    const initialPrivateProbe = await connectionRequest(
      personal.id,
      "/probe",
      {},
    );
    expect(initialPrivateProbe.status).toBe(200);
    const updated = {
      ...original,
      revision: 3,
      setups: [
        {
          ...original.setups[0],
          target: { url: next.endpoint, protocolVersion: "2026-07-28" },
        },
      ],
    };
    app.source.snapshot(43, [updated]);
    const catalogRefreshResult2 = await app.refresh();
    expect(catalogRefreshResult2.status).toBe(200);
    const candidateResponse = await app.request();
    const candidate = candidateResponse.body.providers.find(
      (p: { providerId: string }) => p.providerId === "notes",
    );
    const input = {
      ...selection,
      id: work.id,
      connectionRevision: work.revision,
      revision: candidate.revision,
      digest: candidate.digest,
      name: "Work",
    };
    const preview = await app.request("/update/preview", input);
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    expect(preview.body).toMatchObject({
      connectionId: work.id,
      connectionRevision: work.revision,
      applied: { digest: selected.digest },
      candidate: { digest: candidate.digest },
      changes: { execution: true, credentialBinding: true },
    });
    expect(next.calls).toHaveLength(0);
    const missing = await app.request("/update/prepare", {
      ...input,
      confirmation: preview.body.confirmation,
    });
    expect(missing.body.error.code).toBe("CREDENTIAL_REQUIRED");
    expect(next.calls).toHaveLength(0);
    next.controls.mode = "unauthorized";
    const failed = await app.request("/update/prepare", {
      ...input,
      confirmation: preview.body.confirmation,
      secret: "work-new-secret-canary",
    });
    expect(failed.status).not.toBe(200);
    const workAfterFailedPreparation = await connectionRequest(work.id);
    expect(workAfterFailedPreparation.body.catalog.applied.digest).toBe(
      selected.digest,
    );
    const workProbeAfterFailedPreparation = await connectionRequest(
      work.id,
      "/probe",
      {},
    );
    expect(workProbeAfterFailedPreparation.status).toBe(200);
    await page.context().addCookies(
      app.cookie.split("; ").map((entry) => {
        const separator = entry.indexOf("=");
        return {
          name: entry.slice(0, separator),
          value: entry.slice(separator + 1),
          url: installation.url,
        };
      }),
    );
    await page.goto(`${installation.url}/connections`);
    await page.getByRole("link", { name: "Inspect Work", exact: true }).click();

    await page
      .getByRole("link", { name: "Review provider update", exact: true })
      .click();
    await expect(page.getByLabel("Provider candidate and setup")).toContainText(
      "Example Notes",
    );
    await page
      .getByLabel("Credential (protected input; optional for no auth or OAuth)")
      .fill("work-new-secret-canary");
    await page
      .getByRole("button", { name: "Review exact update", exact: true })
      .click();
    await expect(
      page.getByText("Reviewed provider update", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Prepare update", exact: true })
      .click();
    await expect(
      page.getByRole("alert").filter({ hasText: /credential|upstream/i }),
    ).toBeVisible();
    await expect(
      page.getByLabel(
        "Credential (protected input; optional for no auth or OAuth)",
      ),
    ).toHaveValue("work-new-secret-canary");
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: testInfo.outputPath("provider-update-desktop.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: testInfo.outputPath("provider-update-mobile.png"),
      fullPage: true,
    });
    await expect(page.getByRole("main")).toBeVisible();
    await page
      .getByRole("button", { name: "Close review", exact: true })
      .scrollIntoViewIfNeeded();
    await page.screenshot({
      path: testInfo.outputPath("provider-update-mobile-actions.png"),
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Close review", exact: true })
      .click();
    next.controls.mode = "normal";
    const prepared = await app.request("/update/prepare", {
      ...input,
      confirmation: preview.body.confirmation,
      secret: "work-new-secret-canary",
    });
    expect(prepared.status, JSON.stringify(prepared.body)).toBe(200);
    const workAfterPreparation = await connectionRequest(work.id);
    expect(workAfterPreparation.body.endpoint).toBe(old.endpoint);
    const apply = {
      id: work.id,
      connectionRevision: work.revision,
      attemptId: prepared.body.attemptId,
      confirmation: preview.body.confirmation,
      acknowledgeStale: false,
      confirmUnverifiedAccount: true,
    };
    const applied = await app.request("/update/apply", apply);
    expect(applied.status, JSON.stringify(applied.body)).toBe(200);
    expect(applied.body.catalog.applied.digest).toBe(candidate.digest);
    const workProbeAfterApply = await connectionRequest(work.id, "/probe", {});
    expect(workProbeAfterApply.status).toBe(200);
    const privateProbeAfterApply = await connectionRequest(
      personal.id,
      "/probe",
      {},
    );
    expect(privateProbeAfterApply.status).toBe(200);
    const privateAfterApply = await connectionRequest(personal.id);
    expect(privateAfterApply.body.catalog.applied.digest).toBe(selected.digest);
    expect(
      next.calls.every(
        (c) => c.authorization === "Bearer work-new-secret-canary" && !c.cookie,
      ),
    ).toBe(true);
    expect(
      old.calls.some((c) => c.authorization === "Bearer private-secret-canary"),
    ).toBe(true);
    const appliedUpdate = await app.request("/update/apply", apply);
    expect(appliedUpdate.body.error.code).toBe("CONNECTION_UPDATE_CONFLICT");
    expect(
      JSON.stringify([preview.body, prepared.body, applied.body]),
    ).not.toContain("secret-canary");
  } finally {
    await app.close();
    await old.close();
    await next.close();
  }
});

test("candidate OAuth consent stages a changed issuer/app/resource without replacing the applied grant", async ({
  installation,
}) => {
  const { upstreamOAuthFixture } = await import("./upstream-oauth.js");
  const { browserHeaders } = await import("./management.js");
  const app = await catalogHarness(installation);
  const next = await upstreamOAuthFixture();
  let server = app.server;
  try {
    await server.stop();
    server = installation.serve([
      "--origin",
      installation.url,
      "--dev-consumer-oauth",
      "--dev-catalog",
      "--dev-upstream-oauth",
    ]);
    await server.ready();
    const currentResponse = await app.request();
    const current = currentResponse.body.providers.find(
      (p: { providerId: string }) => p.providerId === "notes",
    );
    const input = {
      origin: current.origin,
      providerId: "notes",
      revision: current.revision,
      digest: current.digest,
      setupId: "remote",
      name: "Work OAuth",
      network: "internal",
      allowPlaintextCredentials: true,
      acknowledgeStale: false,
      account: "Unverified Work",
      resource: "Work notes",
    };
    const initialPreview = await app.request("/create/preview", input);
    const workResponse = await app.request("/create", {
      ...input,
      confirmation: initialPreview.body.confirmation,
    });
    const work = workResponse.body;
    const setup = next.setup("work");
    const {
      clientId: _client,
      clientSecret: _secret,
      metadataEndpoint: _meta,
      resourceMetadataEndpoint: _resourceMeta,
      ...publicSetup
    } = setup;
    const candidateDefinition = {
      ...definition("notes", 2, next.resource.endpoint),
      setups: [
        {
          ...definition().setups[0],
          target: {
            url: next.resource.endpoint,
            protocolVersion: "2026-07-28",
          },
          authentication: {
            type: "oauth-code",
            setup: {
              ...publicSetup,
              authorizationEndpoint: setup.authorizationEndpoint.url,
              tokenEndpoint: setup.tokenEndpoint.url,
            },
          },
        },
      ],
    };
    app.source.snapshot(42, [candidateDefinition]);
    const catalogRefreshResult3 = await app.refresh();
    expect(catalogRefreshResult3.status).toBe(200);
    const candidateResponse2 = await app.request();
    const candidate = candidateResponse2.body.providers.find(
      (p: { providerId: string }) => p.providerId === "notes",
    );
    const selection = {
      ...input,
      id: work.id,
      connectionRevision: work.revision,
      revision: candidate.revision,
      digest: candidate.digest,
    };
    const preview = await app.request("/update/preview", selection);
    expect(preview.status).toBe(200);
    const started = await fetch(
      `${installation.url}/api/management/v1/catalog/update/prepare`,
      {
        method: "POST",
        headers: app.headers,
        body: JSON.stringify({
          ...selection,
          confirmation: preview.body.confirmation,
          oauthSetup: setup,
        }),
      },
    );
    const receipt = await started.json();
    expect(started.status, JSON.stringify(receipt)).toBe(200);
    expect(receipt.state).toBe("authorization-pending");
    const flow = started.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
    const callback = await next.callback(
      receipt.authorization.authorizationUrl,
    );
    const fetchResult = await fetch(callback);
    expect(fetchResult.status).toBe(200);
    expect(next.traffic.filter((c) => c.path === "/token")).toHaveLength(0);
    const headers = browserHeaders(installation.url, `${app.cookie}; ${flow}`);
    const complete = await fetch(
      `${callback.origin}${callback.pathname}/complete`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ query: callback.search }),
      },
    );
    const staged = await complete.json();
    expect(complete.status, JSON.stringify(staged)).toBe(200);
    expect(staged.catalogUpdateId).toBe(receipt.attemptId);
    const inspect = async () => {
      const response = await fetch(
        `${installation.url}/api/management/v1/connections/${work.id}`,
        { headers: app.headers },
      );
      return response.json();
    };
    const inspectResult = await inspect();
    expect(inspectResult.catalog.applied.digest).toBe(current.digest);
    const applied = await fetch(
      `${installation.url}/api/management/v1/catalog/update/apply`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          id: work.id,
          connectionRevision: work.revision,
          attemptId: receipt.attemptId,
          oauthAttemptId: staged.attemptId,
          confirmation: preview.body.confirmation,
          acknowledgeStale: false,
          confirmUnverifiedAccount: true,
        }),
      },
    );
    const result = await applied.json();
    expect(applied.status, JSON.stringify(result)).toBe(200);
    expect(result.catalog.applied.digest).toBe(candidate.digest);
    const probe = await fetch(
      `${installation.url}/api/management/v1/connections/${work.id}/probe`,
      { method: "POST", headers: app.headers, body: "{}" },
    );
    expect(probe.status).toBe(200);
    expect(
      next.resource.calls
        .filter((c) => c.method === "tools/list")
        .every((c) => c.authorization === "Bearer access-work-secret-canary"),
    ).toBe(true);
    expect(next.traffic.filter((c) => c.path === "/token")).toHaveLength(1);
    expect(
      JSON.stringify([preview.body, receipt, staged, result]),
    ).not.toContain("secret-canary");
  } finally {
    await server.stop();
    await app.close();
    await next.close();
  }
});

test("pure guidance retains tool approval while execution updates invalidate selection and Read-only without reviving old approvals", async ({
  installation,
  page,
}) => {
  const { updateHarness, updateRpc } = await import("./provider-updates.js");
  const { controlledClient } = await import("./consumer-client.js");
  const h = await updateHarness(installation);
  const client = await controlledClient(installation.url);
  try {
    h.upstream.controls.tools = [
      {
        name: "search",
        description: "Search records",
        inputSchema: {
          type: "object",
          properties: { query: { type: "string" } },
          required: ["query"],
        },
      },
      {
        name: "send",
        description: "Send a record",
        inputSchema: { type: "object" },
      },
    ];
    await h.request(`connections/${h.work.id}/probe`, {});
    const selected = await h.group("Selected consumers");
    const readonly = await h.group("Read-only consumers");
    await h.grant(selected, h.work.id, "selected");
    await h.grant(readonly, h.work.id, "read-only");
    const path = `access-groups/${selected.id}/grants/${h.work.id}/tools`;
    const inventoryResponse = await h.request(path);
    const inventory = inventoryResponse.body;
    const tool = inventory.tools.find(
      (t: { name: string }) => t.name === "search",
    );
    const catalogResponse = await h.request(
      `${path}/${tool.id}`,
      {
        revision: inventory.revision,
        definitionFingerprint: tool.fingerprint,
        observationRevision: tool.observationRevision,
        selected: true,
      },
      "PUT",
    );
    expect(catalogResponse.status).toBe(200);
    const connectionResponse = await h.request(
      `connections/${h.work.id}/tools/${tool.id}/classification`,
      {
        definitionFingerprint: tool.fingerprint,
        observationRevision: tool.observationRevision,
        classificationRevision: tool.classificationRevision,
        classification: "read-only",
      },
      "PUT",
    );
    expect(connectionResponse.status).toBe(200);
    const tokens = await client.enroll(
      page,
      selected.resource,
      selected.password,
    );
    const call = () => {
      return updateRpc(
        selected.resource,
        tokens.access_token,
        "patchbay.call",
        {
          connectionId: h.work.id,
          toolId: tool.id,
          definitionFingerprint: tool.fingerprint,
          arguments: { query: "approved" },
        },
      );
    };
    const initialApprovedCall = await call();
    expect(initialApprovedCall.result).toBeDefined();
    await h.importRevision({
      ...h.definitionValue,
      summary: "New display guidance",
      setups: h.definitionValue.setups.map((setup) => {
        return {
          ...setup,
          guidance: {
            prerequisites: [],
            steps: [
              { id: "read", text: "Review provider settings", values: [] },
            ],
          },
        };
      }),
    });
    const guidance = await h.stage();
    expect(guidance.preview.changes.execution).toBe(false);
    const appliedUpdate2 = await h.request(
      "catalog/update/apply",
      guidance.apply,
    );
    expect(appliedUpdate2.status).toBe(200);
    const callAfterGuidance = await call();
    expect(callAfterGuidance.result).toBeDefined();
    await h.importRevision({
      ...h.definitionValue,
      setups: h.definitionValue.setups.map((setup) => {
        return {
          ...setup,
          target: { ...setup.target, protocolVersion: "2025-06-18" },
        };
      }),
    });
    const execution = await h.stage();
    expect(execution.preview.changes.execution).toBe(true);
    // A policy change made after review must survive publication.
    const currentInventoryResponse = await h.request(path);
    const currentInventory = currentInventoryResponse.body;
    const blockedTool = currentInventory.tools.find(
      (t: { name: string }) => t.name === "send",
    );
    const catalogResponse2 = await h.request(
      `${path}/${blockedTool.id}`,
      {
        revision: currentInventory.revision,
        definitionFingerprint: blockedTool.fingerprint,
        observationRevision: blockedTool.observationRevision,
        blocked: true,
      },
      "PUT",
    );
    expect(catalogResponse2.status).toBe(200);
    const appliedUpdate3 = await h.request(
      "catalog/update/apply",
      execution.apply,
    );
    expect(appliedUpdate3.status).toBe(200);
    const effects = h.upstream.sideEffects();
    const invalidatedApprovalCall = await call();
    expect(invalidatedApprovalCall.error.data.code).toBe("TOOL_UNAVAILABLE");
    expect(h.upstream.sideEffects()).toBe(effects);
    const connectionProbe = await h.request(
      `connections/${h.work.id}/probe`,
      {},
    );
    expect(connectionProbe.status).toBe(200);
    const changedResponse = await h.request(path);
    const changed = changedResponse.body;
    expect(changed.mode).toBe("selected");
    expect(
      changed.tools.find((t: { id: string }) => t.id === tool.id).selection
        .state,
    ).toBe("invalidated");
    expect(
      changed.tools.find((t: { id: string }) => t.id === blockedTool.id)
        .blocked,
    ).toBe(true);
    const readInventoryResponse = await h.request(
      `access-groups/${readonly.id}/grants/${h.work.id}/tools`,
    );
    const readInventory = readInventoryResponse.body;
    expect(
      readInventory.tools.find((t: { id: string }) => t.id === tool.id)
        .classification.value,
    ).toBe("unknown");
    await h.importRevision(h.definitionValue);
    const revert = await h.stage();
    const appliedUpdate4 = await h.request(
      "catalog/update/apply",
      revert.apply,
    );
    expect(appliedUpdate4.status).toBe(200);
    const connectionProbe2 = await h.request(
      `connections/${h.work.id}/probe`,
      {},
    );
    expect(connectionProbe2.status).toBe(200);
    const revertedApprovalCall = await call();
    expect(revertedApprovalCall.error.data.code).toBe("TOOL_UNAVAILABLE");
    const connectionResponse2 = await h.request(`connections/${h.personal.id}`);
    expect(connectionResponse2.body.catalog.applied.revision).toBe(1);
  } finally {
    await client.close();
    await h.close();
  }
});

for (const change of [
  "Owner edit",
  "candidate superseded",
  "candidate withdrawn",
  "cancelled",
  "expired",
] as const) {
  test(`a ${change} defeats a held provider update without changing the applied snapshot`, async ({
    installation,
  }) => {
    const { updateHarness } = await import("./provider-updates.js");
    const h = await updateHarness(installation);
    try {
      const candidate = await h.importRevision({
        ...h.definitionValue,
        summary: "Pending guidance",
      });
      const staged = await h.stage();
      if (change === "Owner edit") {
        const currentResponse2 = await h.request(`connections/${h.work.id}`);
        const current = currentResponse2.body;
        const {
          catalog: _catalog,
          sourceIdentity: _sourceIdentity,
          credentialScopes: _credentialScopes,
          credential: _credential,
          id: _id,
          tools: _tools,
          ...settings
        } = current;
        const connectionResponse3 = await h.request(
          `connections/${h.work.id}`,
          {
            ...settings,
            credential: { type: "none" },
            name: "Edited during review",
          },
          "PATCH",
        );
        expect(connectionResponse3.status).toBe(200);
      } else if (change === "candidate superseded") {
        await h.importRevision({
          ...h.definitionValue,
          summary: "A different candidate",
        });
      } else if (change === "candidate withdrawn") {
        // Withdrawal is performed below with the exact received local revision.
      } else if (change === "cancelled") {
        const catalogResponse3 = await h.request("catalog/update/cancel", {
          id: h.work.id,
          attemptId: staged.receipt.attemptId,
        });
        expect(catalogResponse3.status).toBe(200);
      } else {
        await installation.advanceClock(600_001);
      }
      if (change === "candidate withdrawn") {
        const catalogResponse4 = await h.request("catalog/local/withdraw", {
          providerId: candidate.providerId,
          revision: candidate.revision,
        });
        expect(catalogResponse4.status).toBe(200);
      }
      const applied = await h.request("catalog/update/apply", staged.apply);
      expect(applied.status).not.toBe(200);
      expect(applied.body.error.message).toMatch(
        /refresh|expired|unavailable|changed/i,
      );
      const currentResponse3 = await h.request(`connections/${h.work.id}`);
      const current = currentResponse3.body;
      expect(current.catalog.applied.digest).toBe(
        h.work.catalog.applied.digest,
      );
      const connectionProbe3 = await h.request(
        `connections/${h.work.id}/probe`,
        {},
      );
      expect(connectionProbe3.status).toBe(200);
    } finally {
      await h.close();
    }
  });
}

test("two explicit applies have one winner and a post-review policy removal remains removed", async ({
  installation,
}) => {
  const { updateHarness } = await import("./provider-updates.js");
  const h = await updateHarness(installation);
  try {
    const group = await h.group("Live policies");
    await h.grant(group, h.work.id);
    await h.importRevision({
      ...h.definitionValue,
      summary: "Pending guidance",
    });
    const first = await h.stage();
    const second = await h.stage();
    const policyResponse = await h.request(`access-groups/${group.id}`);
    const policy = policyResponse.body;
    const groupResponse = await h.request(
      `access-groups/${group.id}/grants/${h.work.id}`,
      { revision: policy.revision },
      "DELETE",
    );
    expect(groupResponse.status).toBe(200);
    const results = await Promise.all([
      h.request("catalog/update/apply", first.apply),
      h.request("catalog/update/apply", second.apply),
    ]);
    expect(results.map((r) => r.status).filter((s) => s === 200)).toHaveLength(
      1,
    );
    const groupResponse2 = await h.request(`access-groups/${group.id}`);
    expect(groupResponse2.body.grants).toEqual([]);
    const connectionResponse4 = await h.request(`connections/${h.work.id}`);
    expect(connectionResponse4.body.revision).toBe(h.work.revision + 1);
  } finally {
    await h.close();
  }
});

test("remote profile CLI reviews, prepares and applies the same exact revision while another Owner session cannot borrow it", async ({
  installation,
}) => {
  const { join } = await import("node:path");
  const { issue } = await import("./management.js");
  const { updateHarness } = await import("./provider-updates.js");
  const h = await updateHarness(installation);
  try {
    const credential = await issue(installation.url, h.cookie);
    const cliDir = join(installation.directory, "cli");
    const login = await installation
      .launch(
        [
          "auth",
          "login",
          "--url",
          installation.url,
          "--profile",
          "updates",
          "--cli-dir",
          cliDir,
          "--token-stdin",
          "--json",
        ],
        false,
        credential.token,
      )
      .result();
    expect(login.code, login.stderr).toBe(0);
    const candidate = await h.importRevision({
      ...h.definitionValue,
      summary: "Remote reviewed guidance",
    });
    const input = h.selection(h.work, candidate);
    async function command(operation: string, value: unknown) {
      const result = await installation
        .launch(
          [
            "catalog",
            operation,
            "--profile",
            "updates",
            "--cli-dir",
            cliDir,
            "--input-stdin",
            "--json",
          ],
          false,
          JSON.stringify(value),
        )
        .result();
      expect(result.code, result.stderr).toBe(0);
      expect(result.stdout + result.stderr).not.toContain(credential.token);
      return JSON.parse(result.stdout);
    }
    const preview = await command("update-preview", input);
    expect(preview.connectionId).toBe(h.work.id);
    const prepared = await command("update-prepare", {
      ...input,
      confirmation: preview.confirmation,
    });
    const apply = {
      id: h.work.id,
      connectionRevision: h.work.revision,
      attemptId: prepared.attemptId,
      confirmation: preview.confirmation,
      acknowledgeStale: false,
      confirmUnverifiedAccount: true,
    };
    const appliedUpdate5 = await h.request("catalog/update/apply", apply);
    expect(appliedUpdate5.status).not.toBe(200);
    const applied = await command("update-apply", apply);
    expect(applied.catalog.applied.digest).toBe(candidate.digest);
  } finally {
    await h.close();
  }
});

test("current source trust and candidate generation are rechecked and switching to a local fork requires its own apply", async ({
  installation,
}) => {
  const { updateHarness } = await import("./provider-updates.js");
  const { catalogKey } = await import("./catalog.js");
  const h = await updateHarness(installation);
  try {
    h.source.snapshot(42, [definition("notes", 2, h.upstream.endpoint)]);
    const catalogRefreshResult4 = await h.refresh();
    expect(catalogRefreshResult4.status).toBe(200);
    const sourceProviderResponse = await h.request("catalog");
    const sourceProvider = sourceProviderResponse.body.providers.find(
      (p: { providerId: string; origin: string }) =>
        p.providerId === "notes" && p.origin !== "local",
    );
    const currentResponse4 = await h.request(`connections/${h.work.id}`);
    const current = currentResponse4.body;
    const selection = {
      ...h.selection(current, sourceProvider),
      origin: sourceProvider.origin,
    };
    const preview = await h.request("catalog/update/preview", selection);
    const prepared = await h.request("catalog/update/prepare", {
      ...selection,
      confirmation: preview.body.confirmation,
    });
    expect(prepared.status, JSON.stringify(prepared.body)).toBe(200);
    const apply = {
      id: h.work.id,
      connectionRevision: current.revision,
      attemptId: prepared.body.attemptId,
      confirmation: preview.body.confirmation,
      acknowledgeStale: false,
      confirmUnverifiedAccount: true,
    };
    const fork = await h.request("catalog/local/fork", {
      origin: sourceProvider.origin,
      providerId: sourceProvider.providerId,
      revision: sourceProvider.revision,
      digest: sourceProvider.digest,
    });
    expect(fork.status).toBe(200);
    const replacement = catalogKey();
    await h.configure({
      ...h.configuration,
      publicKeys: [replacement.publicKey],
    });
    const appliedUpdate6 = await h.request("catalog/update/apply", apply);
    expect(appliedUpdate6.body.error.code).toBe("CATALOG_UNTRUSTED");
    const connectionResponse5 = await h.request(`connections/${h.work.id}`);
    expect(connectionResponse5.body.catalog.applied.origin).toBe("local");
    const local = await h.stage(current, fork.body);
    const appliedUpdate7 = await h.request("catalog/update/apply", local.apply);
    expect(appliedUpdate7.status).toBe(200);
    const connectionResponse6 = await h.request(`connections/${h.work.id}`);
    expect(connectionResponse6.body.catalog.applied.providerId).toBe(
      fork.body.providerId,
    );
    const connectionResponse7 = await h.request(`connections/${h.personal.id}`);
    expect(connectionResponse7.body.catalog.applied.providerId).toBe(
      h.personal.catalog.applied.providerId,
    );
  } finally {
    await h.close();
  }
});

test("a failed durable publication leaves the old applied digest recoverable after restart", async ({
  installation,
}) => {
  const { tryCatch } = await import("@patchbay/utils");
  const { updateHarness } = await import("./provider-updates.js");
  const h = await updateHarness(installation);
  let server = h.server;
  const flags = [
    "--origin",
    installation.url,
    "--dev-consumer-oauth",
    "--dev-catalog",
  ];
  try {
    await h.importRevision({
      ...h.definitionValue,
      setups: h.definitionValue.setups.map((s) => {
        return {
          ...s,
          guidance: {
            prerequisites: [],
            steps: Array.from({ length: 32 }, (_, i) => {
              return {
                id: `step-${i}`,
                text: "x".repeat(2000),
                values: [],
              };
            }),
          },
        };
      }),
    });
    const staged = await h.stage();
    await server.stop();
    const fileLimit = await installation.startupWriteLimit(flags);
    server = installation.serve(flags, fileLimit);
    await server.ready();
    const [error, response] = await tryCatch(() =>
      h.request("catalog/update/apply", staged.apply),
    );
    expect(error !== null || response?.status !== 200).toBe(true);
    await server.stop();
    server = installation.serve(flags);
    await server.ready();
    const currentResponse5 = await h.request(`connections/${h.work.id}`);
    const current = currentResponse5.body;
    expect(current.catalog.applied.digest).toBe(h.work.catalog.applied.digest);
    expect(current.revision).toBe(h.work.revision);
    const connectionProbe4 = await h.request(
      `connections/${h.work.id}/probe`,
      {},
    );
    expect(connectionProbe4.status).toBe(200);
    const appliedUpdate8 = await h.request(
      "catalog/update/apply",
      staged.apply,
    );
    expect(appliedUpdate8.status).toBe(200);
  } finally {
    await server.stop();
    await h.close();
  }
});

test("malformed candidate MCP input schemas fail preparation and the applied setup remains callable", async ({
  installation,
}) => {
  const { updateHarness } = await import("./provider-updates.js");
  const h = await updateHarness(installation);
  try {
    const candidate = await h.importRevision({
      ...h.definitionValue,
      summary: "Candidate guidance",
    });
    const input = h.selection(h.work, candidate);
    const preview = await h.request("catalog/update/preview", input);
    h.upstream.controls.tools = [
      { name: "search", inputSchema: { type: "string" } },
    ];
    const prepared = await h.request("catalog/update/prepare", {
      ...input,
      confirmation: preview.body.confirmation,
    });
    expect(prepared.status, JSON.stringify(prepared.body)).not.toBe(200);
    expect(prepared.body.error.message).toMatch(/schema|supported|candidate/i);
    delete h.upstream.controls.tools;
    const connectionProbe5 = await h.request(
      `connections/${h.work.id}/probe`,
      {},
    );
    expect(connectionProbe5.status).toBe(200);
    const connectionResponse8 = await h.request(`connections/${h.work.id}`);
    expect(connectionResponse8.body.catalog.applied.digest).toBe(
      h.work.catalog.applied.digest,
    );
  } finally {
    await h.close();
  }
});

test("Owner logout invalidates a prepared update and a new session cannot adopt it", async ({
  installation,
}) => {
  const { updateHarness } = await import("./provider-updates.js");
  const { login, browserHeaders } = await import("./management.js");
  const h = await updateHarness(installation);
  try {
    await h.importRevision({ ...h.definitionValue, summary: "Held review" });
    const staged = await h.stage();
    const logout = await fetch(`${installation.url}/api/auth/sign-out`, {
      method: "POST",
      headers: h.headers,
      body: "{}",
    });
    expect(logout.status).toBe(200);
    const appliedUpdate9 = await h.request(
      "catalog/update/apply",
      staged.apply,
    );
    expect(appliedUpdate9.status).toBe(401);
    const cookie = await login(installation.url);
    const headers = browserHeaders(installation.url, cookie);
    const rejected = await fetch(
      `${installation.url}/api/management/v1/catalog/update/apply`,
      { method: "POST", headers, body: JSON.stringify(staged.apply) },
    );
    expect(rejected.status).not.toBe(200);
    const current = await fetch(
      `${installation.url}/api/management/v1/connections/${h.work.id}`,
      { headers },
    );
    const currentBody = await current.json();
    expect(currentBody.catalog.applied.digest).toBe(
      h.work.catalog.applied.digest,
    );
  } finally {
    await h.close();
  }
});

test("preparation cancellation and shutdown release bounded discovery without publishing an update", async ({
  installation,
}) => {
  const { tryCatch } = await import("@patchbay/utils");
  const { updateHarness } = await import("./provider-updates.js");
  const h = await updateHarness(installation);
  try {
    const candidate = await h.importRevision({
      ...h.definitionValue,
      summary: "Held discovery",
    });
    const input = h.selection(h.work, candidate);
    const preview = await h.request("catalog/update/preview", input);
    h.upstream.controls.holdList = true;
    const controller = new AbortController();
    const preparing = tryCatch(() => {
      return fetch(
        `${installation.url}/api/management/v1/catalog/update/prepare`,
        {
          method: "POST",
          headers: h.headers,
          signal: controller.signal,
          body: JSON.stringify({
            ...input,
            confirmation: preview.body.confirmation,
          }),
        },
      );
    });
    await expect
      .poll(
        () => h.upstream.calls.filter((c) => c.method === "tools/list").length,
      )
      .toBe(1);
    controller.abort();
    const preparingResult = await preparing;
    expect(preparingResult[0]).not.toBeNull();
    const stopping = performance.now();
    await h.server.stop();
    expect(performance.now() - stopping).toBeLessThan(6500);
    h.upstream.release();
    h.upstream.controls.holdList = false;
    const server = h.serve();
    await server.ready();
    const currentResponse6 = await h.request(`connections/${h.work.id}`);
    const current = currentResponse6.body;
    expect(current.catalog.applied.digest).toBe(h.work.catalog.applied.digest);
    await server.stop();
  } finally {
    h.upstream.release();
    await h.close();
  }
});
