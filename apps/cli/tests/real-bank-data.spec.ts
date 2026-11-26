import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import Database from "better-sqlite3";
import { z } from "zod";
import { connectionSecretStore } from "../../../packages/services/dist/connection-secret.js";
import { controlledClient } from "./consumer-client.js";
import { consumerInstallation } from "./consumer-installation.js";
import { expect, test } from "./installation.js";
import { externalSearchItems } from "./search-inventory.js";

const endpoint = "https://bank-data-mcp.up.railway.app/mcp";
const sourceId = "452cc03a-bae0-4341-8e7b-ac1aa2c5b0d7";
const bindingSchema = z.object({
  adapter: z.literal("remote-mcp"),
  id: z.uuid(),
  endpoint: z.literal(endpoint),
  network: z.literal("public"),
  protocolVersion: z.literal("2025-11-25"),
  credentialType: z.enum(["bearer", "header"]),
  headerName: z.string().nullable(),
  credentialGeneration: z.int().positive(),
  encryptedCredential: z.string().min(1),
});
const scopeSchema = bindingSchema
  .pick({
    id: true,
    credentialType: true,
    headerName: true,
    credentialGeneration: true,
    encryptedCredential: true,
  })
  .extend({ label: z.string() });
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
for (const reverseRoutes of [false, true]) {
  test(`real Bank Data permits Selected reads under ${reverseRoutes ? "bookkeeping primary" : "all-banks primary"} and denies mutations`, async ({
    installation,
    page,
  }) => {
    const sourceDirectory = process.env.PATCHBAY_REAL_BANK_DATA_DIR;
    test.skip(
      !sourceDirectory,
      "Requires explicit operator-authorized retained Bank Data credentials; ordinary fixtures do not prove real-provider access.",
    );
    test.setTimeout(120000);
    if (!sourceDirectory) {
      return;
    }
    // Read-only credential setup uses the installation's actual authenticated bindings.
    // No Owner/consumer authority is copied and no source database rows are changed.
    const db = new Database(join(sourceDirectory, "patchbay.sqlite"), {
      readonly: true,
    });
    const key = await readFile(join(sourceDirectory, "installation.key"));
    const secrets: string[] = [];
    let saved: z.infer<typeof bindingSchema>;
    let scopes: z.infer<typeof scopeSchema>[];
    try {
      const identity = z
        .object({ installationId: z.uuid() })
        .parse(
          db
            .prepare(
              "select installation_id as installationId from installation",
            )
            .get(),
        );
      const raw = z
        .object({ credentialScopes: z.string() })
        .passthrough()
        .parse(
          db
            .prepare(
              "select adapter,id,endpoint,network,protocol_version as protocolVersion,credential_type as credentialType,header_name as headerName,credential_generation as credentialGeneration,encrypted_credential as encryptedCredential,credential_scopes as credentialScopes from connection where id=?",
            )
            .get(sourceId),
        );
      saved = bindingSchema.parse(raw);
      scopes = z
        .array(scopeSchema)
        .length(1)
        .parse(JSON.parse(raw.credentialScopes));
      const store = connectionSecretStore(key, identity.installationId);
      secrets.push(await store.decrypt(saved, saved.encryptedCredential));
      for (const scope of scopes) {
        secrets.push(
          await store.decrypt(
            { ...saved, ...scope, credentialScopeConnectionId: saved.id },
            scope.encryptedCredential,
          ),
        );
      }
    } finally {
      db.close();
      key.fill(0);
    }
    const inputs = [
      { binding: saved, secret: secrets[0], label: "All banks" },
      ...scopes.map((scope, index) => {
        return {
          binding: { ...saved, ...scope },
          secret: secrets[index + 1],
          label: scope.label,
        };
      }),
    ];
    if (reverseRoutes) {
      inputs.reverse();
    }
    const primary = inputs[0];
    if (!primary?.secret) {
      throw new Error("Primary credential unavailable");
    }
    const app = await consumerInstallation(installation);
    const client = await controlledClient(installation.url);
    const root = `${installation.url}/api/management/v1`;
    const request = async (
      path: string,
      body?: unknown,
      method = body === undefined ? "GET" : "POST",
    ) => {
      const response = await fetch(`${root}/${path}`, {
        method,
        headers: app.headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const result = await response.json();
      expect(response.status).toBe(200);
      return result;
    };
    try {
      const credential = (binding: typeof saved, secret: string) => {
        return binding.credentialType === "header"
          ? { type: "header", headerName: binding.headerName, secret }
          : { type: "bearer", secret };
      };
      let connection = await request("connections", {
        name: "Bank Data verification",
        providerName: "Bank Data",
        endpoint,
        network: "public",
        allowPlaintextCredentials: false,
        protocolVersion: "2025-11-25",
        credential: credential(primary.binding, primary.secret),
      });
      for (const input of inputs.slice(1)) {
        const secret = input.secret;
        if (!secret) {
          throw new Error("Additional credential unavailable");
        }
        connection = await request(
          `connections/${connection.id}/credential-scopes`,
          {
            revision: connection.revision,
            label: input.label,
            sourceIdentity: "Bank Data service installation",
            confirmSameSource: true,
            credential: credential(input.binding, secret),
          },
        );
      }
      await request(`connections/${connection.id}/probe`, {});
      const observed = await request(`connections/${connection.id}`);
      expect(observed.tools.length).toBe(10);
      expect(
        observed.tools.filter((tool: { available: boolean }) => tool.available)
          .length,
      ).toBe(10);
      const bankRead = observed.tools.find(
        (tool: { name: string }) => tool.name === "list_all_bank_accounts",
      );
      const bookkeepingRead = observed.tools.find((tool: { name: string }) => {
        return tool.name === "list_bookkeeping_transactions";
      });
      expect(Boolean(bankRead?.credentialId)).toBe(reverseRoutes);
      expect(bookkeepingRead?.credentialId).toBeNull();
      const group = await app.group("Temporary Bank Data Selected reads");
      await request(
        `access-groups/${group.id}/grants/${connection.id}`,
        { revision: group.revision, mode: "selected" },
        "PUT",
      );
      const readNames = [
        "list_all_bank_accounts",
        "list_bookkeeping_transactions",
      ];
      for (const name of readNames) {
        const inventory = await request(
          `access-groups/${group.id}/grants/${connection.id}/tools`,
        );
        const tool = inventory.tools.find(
          (item: { name: string }) => item.name === name,
        );
        if (!tool) {
          throw new Error("Required safe read tool missing");
        }
        await request(
          `access-groups/${group.id}/grants/${connection.id}/tools/${tool.id}`,
          {
            revision: inventory.revision,
            definitionFingerprint: tool.fingerprint,
            observationRevision: tool.observationRevision,
            selected: true,
          },
          "PUT",
        );
      }
      const tokens = await client.enroll(page, group.resource, group.password);
      const search = await rpc(
        group.resource,
        tokens.access_token,
        "patchbay.search",
        {},
      );
      expect(search.error?.data?.code).toBeUndefined();
      const items = search.result.structuredContent.items;
      const external = externalSearchItems(items);
      expect(
        external.map((item: { toolName: string }) => item.toolName).sort(),
      ).toEqual([...readNames].sort());
      for (const item of external) {
        const result = await rpc(
          group.resource,
          tokens.access_token,
          "patchbay.call",
          {
            connectionId: connection.id,
            toolId: item.toolId,
            definitionFingerprint: item.definitionFingerprint,
            arguments:
              item.toolName === "list_bookkeeping_transactions"
                ? { limit: 1 }
                : {},
          },
        );
        expect(result.error?.data?.code).toBeUndefined();
        expect(Boolean(result.result)).toBe(true);
        expect(result.result?.isError ?? false).toBe(false);
      }
      const mutation = observed.tools.find((tool: { name: string }) => {
        return tool.name === "record_bookkeeping_transaction";
      });
      if (!mutation) {
        throw new Error("Expected controlled-denial target missing");
      }
      const denied = await rpc(
        group.resource,
        tokens.access_token,
        "patchbay.call",
        {
          connectionId: connection.id,
          toolId: mutation.id,
          definitionFingerprint: mutation.fingerprint,
          arguments: {},
        },
      );
      expect(denied.error?.data?.code).toBe("TOOL_UNAVAILABLE");
      const state = await request(`access-groups/${group.id}`);
      await request(
        `access-groups/${group.id}/grants/${connection.id}`,
        { revision: state.revision },
        "DELETE",
      );
      const item = items[0];
      const revoked = await rpc(
        group.resource,
        tokens.access_token,
        "patchbay.call",
        {
          connectionId: connection.id,
          toolId: item.toolId,
          definitionFingerprint: item.definitionFingerprint,
          arguments: {},
        },
      );
      expect(revoked.error?.data?.code).toBe("TOOL_UNAVAILABLE");
      await writeFile(
        `/tmp/patchbay-43-real-provider${reverseRoutes ? "-reversed" : ""}-evidence.json`,
        JSON.stringify(
          {
            endpoint,
            protocolVersion: "2025-11-25",
            retainedConnectionId: sourceId,
            disposableInstallation: true,
            primaryCredential: reverseRoutes ? "bookkeeping" : "all-banks",
            bankReadCredentialRoute: reverseRoutes
              ? "additional all-banks scope"
              : "primary all-banks",
            bookkeepingReadCredentialRoute: reverseRoutes
              ? "primary bookkeeping"
              : "primary all-banks",
            discoveredUsableTools: 10,
            selectedReads: readNames,
            realReadsPassed: 2,
            mutationDenied: true,
            liveGrantRemovalDenied: true,
            financialMutationsAttempted: 0,
            retainedClientInteroperabilityVerified: false,
          },
          null,
          2,
        ),
        { mode: 0o600 },
      );
    } finally {
      secrets.length = 0;
      await client.close();
    }
  });
}
