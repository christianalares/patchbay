import { catalogHarness, definition } from "./catalog.js";
import { expect } from "./installation.js";
import { upstreamFixture } from "./upstream.js";

export async function updateHarness(
  installation: Parameters<typeof catalogHarness>[0],
) {
  const app = await catalogHarness(installation);
  const upstream = await upstreamFixture();
  const definitionValue = definition("custom", 1, upstream.endpoint);
  const imported = await app.request("/local/import", definitionValue);
  expect(imported.status).toBe(200);
  let provider = imported.body;
  const selection = (
    connection: { id: string; revision: number; name: string },
    candidate = provider,
  ) => {
    return {
      id: connection.id,
      connectionRevision: connection.revision,
      origin: "local",
      providerId: candidate.providerId,
      revision: candidate.revision,
      digest: candidate.digest,
      setupId: "remote",
      name: connection.name,
      network: "internal",
      allowPlaintextCredentials: false,
      acknowledgeStale: false,
      account: "Unverified Work",
      resource: "Work resources",
    };
  };
  async function request(path: string, input?: unknown, method?: string) {
    const response = await fetch(
      `${installation.url}/api/management/v1/${path}`,
      {
        method: method ?? (input === undefined ? "GET" : "POST"),
        headers: app.headers,
        ...(input === undefined ? {} : { body: JSON.stringify(input) }),
      },
    );
    const responseBody = await response.json();
    return { status: response.status, body: responseBody };
  }
  async function create(name: string) {
    const input = {
      ...selection({ id: crypto.randomUUID(), revision: 1, name }),
    };
    const { id: _id, connectionRevision: _revision, ...settings } = input;
    const preview = await app.request("/create/preview", settings);
    const created = await app.request("/create", {
      ...settings,
      confirmation: preview.body.confirmation,
    });
    expect(created.status).toBe(200);
    return created.body;
  }
  const work = await create("Work");
  const personal = await create("Private");
  async function importRevision(value: unknown) {
    const result = await request(
      `catalog/local/import?providerId=${provider.providerId}&revision=${provider.revision}`,
      value,
    );
    expect(result.status, JSON.stringify(result.body)).toBe(200);
    provider = result.body;
    return provider;
  }
  async function stage(connection = work, candidate = provider) {
    const currentResponse = await request(`connections/${connection.id}`);
    const current = currentResponse.body;
    const input = selection(current, candidate);
    const preview = await app.request("/update/preview", input);
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    const prepared = await app.request("/update/prepare", {
      ...input,
      confirmation: preview.body.confirmation,
    });
    expect(prepared.status, JSON.stringify(prepared.body)).toBe(200);
    return {
      preview: preview.body,
      receipt: prepared.body,
      input,
      apply: {
        id: current.id,
        connectionRevision: current.revision,
        attemptId: prepared.body.attemptId,
        confirmation: preview.body.confirmation,
        acknowledgeStale: false,
        confirmUnverifiedAccount: true,
      },
    };
  }
  async function grant(group: { id: string }, id: string, mode = "all") {
    const current = await request(`access-groups/${group.id}`);
    const result = await request(
      `access-groups/${group.id}/grants/${id}`,
      { revision: current.body.revision, mode },
      "PUT",
    );
    expect(result.status).toBe(200);
    return result.body;
  }
  return {
    ...app,
    upstream,
    work,
    personal,
    definitionValue,
    request,
    create,
    selection,
    importRevision,
    stage,
    grant,
    close: async () => {
      await app.close();
      await upstream.close();
    },
  };
}

export async function updateRpc(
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
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  const text = await response.text();
  const payload = response.headers
    .get("content-type")
    ?.includes("text/event-stream")
    ? text
        .split("\n")
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5))
        .join("\n")
    : text;
  return JSON.parse(payload);
}
