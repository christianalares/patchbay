import { catalogHarness, definition } from "./catalog.js";
import { controlledClient } from "./consumer-client.js";
import { expect, test } from "./installation.js";
import { description, openapiFixture } from "./openapi.js";
import { updateRpc } from "./provider-updates.js";

test("an OpenAPI operation/schema update changes the applied manifest only after explicit publication", async ({
  installation,
  page,
}) => {
  const h = await catalogHarness(installation);
  const upstream = await openapiFixture();
  const client = await controlledClient(installation.url);
  try {
    const document = description(upstream.endpoint);
    const value = {
      ...definition("api"),
      setups: [
        {
          ...definition().setups[0],
          profile: "openapi-json-v1",
          target: {
            document,
            baseUrl: upstream.endpoint,
            securityScheme: "",
            securitySelections: {},
          },
        },
      ],
    };
    const providerResponse = await h.request("/local/import", value);
    let provider = providerResponse.body;
    const input = {
      origin: "local",
      providerId: provider.providerId,
      revision: provider.revision,
      digest: provider.digest,
      setupId: "remote",
      name: "API Work",
      network: "internal",
      allowPlaintextCredentials: false,
      acknowledgeStale: false,
      account: "Unverified API",
      resource: "Selected API resources",
    };
    const preview = await h.request("/create/preview", input);
    const workResponse = await h.request("/create", {
      ...input,
      confirmation: preview.body.confirmation,
    });
    let work = workResponse.body;
    const base = `${installation.url}/api/management/v1`;
    const group = await h.group("API consumers");
    const granted = await fetch(
      `${base}/access-groups/${group.id}/grants/${work.id}`,
      {
        method: "PUT",
        headers: h.headers,
        body: JSON.stringify({ revision: group.revision, mode: "all" }),
      },
    );
    expect(granted.status).toBe(200);
    const tokens = await client.enroll(page, group.resource, group.password);
    const found = await updateRpc(
      group.resource,
      tokens.access_token,
      "patchbay.search",
      { connectionId: work.id },
    );
    const item = found.result.structuredContent.items[0];
    const call = (tool = item) => {
      return updateRpc(group.resource, tokens.access_token, "patchbay.call", {
        connectionId: work.id,
        toolId: tool.toolId,
        definitionFingerprint: tool.definitionFingerprint,
        arguments: { path: { id: "chosen" } },
      });
    };
    const toolCallResult = await call();
    expect(toolCallResult.result.structuredContent.value).toBe(
      "useful-result-canary",
    );
    const displayDocument = {
      ...document,
      info: { title: "Updated API display title", version: "2" },
    };
    const displayValue = {
      ...value,
      setups: value.setups.map((s) => {
        return {
          ...s,
          target: { ...s.target, document: displayDocument },
        };
      }),
    };
    const displayImport = await fetch(
      `${base}/catalog/local/import?providerId=${provider.providerId}&revision=${provider.revision}`,
      {
        method: "POST",
        headers: h.headers,
        body: JSON.stringify(displayValue),
      },
    );
    const displayImportBody = await displayImport.json();
    provider = displayImportBody;
    expect(displayImport.status).toBe(200);
    const displayInput = {
      ...input,
      id: work.id,
      connectionRevision: work.revision,
      revision: provider.revision,
      digest: provider.digest,
    };
    const displayPreview = await h.request("/update/preview", displayInput);
    expect(displayPreview.body.changes.execution).toBe(false);
    const displayPrepared = await h.request("/update/prepare", {
      ...displayInput,
      confirmation: displayPreview.body.confirmation,
    });
    expect(displayPrepared.status).toBe(200);
    const displayApply = await h.request("/update/apply", {
      id: work.id,
      connectionRevision: work.revision,
      attemptId: displayPrepared.body.attemptId,
      confirmation: displayPreview.body.confirmation,
      acknowledgeStale: false,
      confirmUnverifiedAccount: true,
    });
    expect(displayApply.status).toBe(200);
    work = displayApply.body;
    const toolCallResult2 = await call();
    expect(toolCallResult2.result).toBeDefined();
    const changed = {
      ...document,
      paths: {
        "/items/{id}": {
          get: {
            ...document.paths["/items/{id}"].get,
            description: "Updated consumed tool description",
          },
        },
      },
    };
    const update = {
      ...value,
      setups: value.setups.map((s) => {
        return {
          ...s,
          target: { ...s.target, document: changed },
        };
      }),
    };
    const imported = await fetch(
      `${base}/catalog/local/import?providerId=${provider.providerId}&revision=${provider.revision}`,
      { method: "POST", headers: h.headers, body: JSON.stringify(update) },
    );
    const importedBody = await imported.json();
    provider = importedBody;
    expect(imported.status).toBe(200);
    const choice = {
      ...input,
      id: work.id,
      connectionRevision: work.revision,
      revision: provider.revision,
      digest: provider.digest,
    };
    const review = await h.request("/update/preview", choice);
    expect(review.body.changes.execution).toBe(true);
    expect(review.body.diff.target.candidate.setupJson).toContain(
      "Updated consumed tool description",
    );
    const prepared = await h.request("/update/prepare", {
      ...choice,
      confirmation: review.body.confirmation,
    });
    expect(prepared.status, JSON.stringify(prepared.body)).toBe(200);
    const toolCallResult3 = await call();
    expect(toolCallResult3.result).toBeDefined();
    const before = upstream.requests.length;
    const applied = await h.request("/update/apply", {
      id: work.id,
      connectionRevision: work.revision,
      attemptId: prepared.body.attemptId,
      confirmation: review.body.confirmation,
      acknowledgeStale: false,
      confirmUnverifiedAccount: true,
    });
    expect(applied.status).toBe(200);
    expect(upstream.requests).toHaveLength(before);
    const toolCallResult4 = await call();
    expect(toolCallResult4.error.data.code).toBe("TOOL_DEFINITION_CHANGED");
    const updated = await updateRpc(
      group.resource,
      tokens.access_token,
      "patchbay.search",
      { connectionId: work.id },
    );
    const current = updated.result.structuredContent.items[0];
    expect(current.toolId).toBe(item.toolId);
    expect(current.definitionFingerprint).not.toBe(item.definitionFingerprint);
    const toolCallResult5 = await call(current);
    expect(toolCallResult5.result.structuredContent.value).toBe(
      "useful-result-canary",
    );
    expect(upstream.requests).toHaveLength(before + 1);
  } finally {
    await client.close();
    await h.close();
    await upstream.close();
  }
});
