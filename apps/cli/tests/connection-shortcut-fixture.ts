import type { consumerInstallation } from "./consumer-installation.js";
import { expect } from "./installation.js";

export function ownerApi(
  app: Awaited<ReturnType<typeof consumerInstallation>>,
) {
  return async (path: string, method = "GET", input?: unknown) => {
    const response = await fetch(`${app.origin}/api/management/v1/${path}`, {
      method,
      headers: app.headers,
      ...(input === undefined ? {} : { body: JSON.stringify(input) }),
    });
    const body = await response.json();
    return { status: response.status, body };
  };
}

export function connectionSettings(name: string, endpoint: string) {
  return {
    name,
    endpoint,
    providerName: "Fixture",
    network: "internal",
    allowPlaintextCredentials: true,
    protocolVersion: "2026-07-28",
    credential: { type: "bearer", secret: "shortcut-test-credential-canary" },
  };
}

export async function changeGrant(
  owner: ReturnType<typeof ownerApi>,
  groupId: string,
  connectionId: string,
  mode?: "all" | "selected",
) {
  const groupPath = `access-groups/${groupId}`;
  const current = await owner(groupPath);
  const grant = await owner(
    `${groupPath}/grants/${connectionId}`,
    mode ? "PUT" : "DELETE",
    {
      revision: current.body.revision,
      ...(mode ? { mode } : {}),
    },
  );
  expect(grant.status, JSON.stringify(grant.body)).toBe(200);
}

export async function rpc(
  resource: string,
  token: string,
  name: string,
  args = {},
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
      method: name === "tools/list" ? name : "tools/call",
      ...(name === "tools/list" ? {} : { params: { name, arguments: args } }),
    }),
  });
  const body = await response.text();
  const payload = response.headers
    .get("content-type")
    ?.includes("text/event-stream")
    ? body
        .split("\n")
        .find((line) => line.startsWith("data:"))
        ?.slice(5)
    : body;
  return { status: response.status, body: JSON.parse(payload ?? "null") };
}
