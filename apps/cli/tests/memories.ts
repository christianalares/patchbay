import { tryCatch } from "@patchbay/utils";
import type { Page } from "@playwright/test";
import { z } from "zod";
import { controlledClient } from "./consumer-client.js";
import { consumerInstallation } from "./consumer-installation.js";
import { type createInstallation, expect } from "./installation.js";

export const memoryToolSchema = z.object({
  id: z.string(),
  name: z.string(),
  available: z.boolean(),
  fingerprint: z.string().nullable(),
});
const connectionSchema = z.object({
  id: z.string(),
  revision: z.number(),
  tools: z.array(memoryToolSchema),
});
const envelopeSchema = z.object({
  error: z
    .object({ data: z.object({ code: z.string() }).optional() })
    .optional(),
  result: z
    .object({
      isError: z.boolean().optional(),
      content: z.array(
        z.object({ type: z.string(), text: z.string().optional() }),
      ),
      structuredContent: z.record(z.string(), z.unknown()).optional(),
    })
    .optional(),
});

export async function memoriesJson(text: string): Promise<unknown> {
  const [error, value] = await tryCatch(() => {
    return JSON.parse(text) as unknown;
  });
  if (error) {
    throw new Error("Invalid JSON at the Memories verification boundary");
  }
  return value;
}

export async function memoriesRpc(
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
  const value = await memoriesJson(payload);
  return envelopeSchema.parse(value);
}

export async function memoryPayload(
  result: Awaited<ReturnType<typeof memoriesRpc>>,
) {
  expect(result.error?.data?.code).toBeUndefined();
  expect(result.result?.isError ?? false).toBe(false);
  const text = result.result?.content.find(
    (item) => item.type === "text",
  )?.text;
  if (!text) {
    throw new Error("Memories returned no text result");
  }
  return memoriesJson(text);
}

export async function memoriesConsumer(
  installation: Awaited<ReturnType<typeof createInstallation>>,
  page: Page,
  endpoint: string,
  secret: string,
  selected: string[],
  internal = false,
) {
  const app = await consumerInstallation(installation);
  const client = await controlledClient(installation.url);
  try {
    async function management<S extends z.ZodType>(
      path: string,
      schema: S,
      body?: unknown,
      method = body === undefined ? "GET" : "POST",
    ) {
      const response = await fetch(
        `${installation.url}/api/management/v1/${path}`,
        {
          method,
          headers: app.headers,
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        },
      );
      expect(response.status).toBe(200);
      const value: unknown = await response.json();
      return schema.parse(value);
    }
    const created = await management(
      "connections",
      z.object({ id: z.string() }),
      {
        name: "Memories verification",
        providerName: "Memories",
        endpoint,
        network: internal ? "internal" : "public",
        allowPlaintextCredentials: internal,
        protocolVersion: "2025-11-25",
        credential: { type: "bearer", secret },
      },
    );
    await management(`connections/${created.id}/probe`, z.unknown(), {});
    const connection = await management(
      `connections/${created.id}`,
      connectionSchema,
    );
    const group = await app.group("Memories verification policy");
    await management(
      `access-groups/${group.id}/grants/${connection.id}`,
      z.unknown(),
      { revision: group.revision, mode: "selected" },
      "PUT",
    );
    async function select(name: string, enabled: boolean) {
      const inventory = await management(
        `access-groups/${group.id}/grants/${connection.id}/tools`,
        z.object({
          revision: z.number(),
          tools: z.array(
            memoryToolSchema.extend({ observationRevision: z.number() }),
          ),
        }),
      );
      const tool = inventory.tools.find((item) => item.name === name);
      if (!tool) {
        throw new Error("Required Memories tool missing");
      }
      await management(
        `access-groups/${group.id}/grants/${connection.id}/tools/${tool.id}`,
        z.unknown(),
        {
          revision: inventory.revision,
          definitionFingerprint: tool.fingerprint,
          observationRevision: tool.observationRevision,
          selected: enabled,
        },
        "PUT",
      );
    }
    for (const name of selected) {
      await select(name, true);
    }
    const tokens = await client.enroll(page, group.resource, group.password);
    function rpc(name: string, args: unknown) {
      return memoriesRpc(group.resource, tokens.access_token, name, args);
    }
    function call(name: string, args: unknown) {
      const tool = connection.tools.find((item) => item.name === name);
      if (!tool) {
        throw new Error("Required Memories tool missing");
      }
      return rpc("patchbay.call", {
        connectionId: connection.id,
        toolId: tool.id,
        definitionFingerprint: tool.fingerprint,
        arguments: args,
      });
    }
    return { app, client, connection, group, management, rpc, call, select };
  } catch (error) {
    await client.close();
    throw error;
  }
}
