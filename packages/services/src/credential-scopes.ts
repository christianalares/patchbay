import { createHash } from "node:crypto";
import { connectionSettingsSchema } from "@patchbay/contracts";
import { OperationError, tryCatch } from "@patchbay/utils";
import { eq } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type { connectionSecretStore } from "./connection-secret.js";
import { discoverRemoteTools } from "./remote-mcp.js";
import { connection, type SavedCredentialScope } from "./schema.js";
import type { prepareTools } from "./tool-preparation.js";
import type { DiscoveryBudget } from "./upstream-response.js";

type SavedConnection = typeof connection.$inferSelect;
export function scopeBinding(
  saved: SavedConnection,
  scope: SavedCredentialScope,
) {
  return { ...saved, ...scope, credentialScopeConnectionId: saved.id };
}
export function scopedSettings(saved: SavedConnection) {
  return connectionSettingsSchema.parse({
    name: saved.name,
    providerName: saved.providerName,
    adapter: saved.adapter,
    endpoint: saved.endpoint,
    network: saved.network,
    allowPlaintextCredentials: saved.allowPlaintextCredentials,
    protocolVersion: saved.protocolVersion,
    securityScheme: saved.securityScheme,
    securitySelections: saved.securitySelections,
    credential: {
      type: saved.credentialType,
      ...(saved.headerName ? { headerName: saved.headerName } : {}),
    },
  });
}
export function scopeFingerprint(
  fingerprint: string,
  scope?: SavedCredentialScope,
) {
  return scope
    ? `sha256:${createHash("sha256")
        .update(
          JSON.stringify([fingerprint, scope.id, scope.credentialGeneration]),
        )
        .digest("hex")}`
    : fingerprint;
}
export async function discoverCredentialScopeInventories(
  saved: SavedConnection,
  secrets: ReturnType<typeof connectionSecretStore>,
  signal: AbortSignal,
  assertCurrent: () => void,
) {
  const discoveryBudget: DiscoveryBudget = { wireBytes: 0, decodedBytes: 0 };
  const inventories: {
    scope: SavedCredentialScope | null;
    tools: Awaited<ReturnType<typeof prepareTools>>;
  }[] = [];
  const bindings = [
    { scope: null, binding: saved },
    ...saved.credentialScopes.map((scope) => {
      return {
        scope,
        binding: scopeBinding(saved, scope),
      };
    }),
  ];
  for (const { scope, binding } of bindings) {
    assertCurrent();
    if (binding.credentialStatus !== "ready") {
      throw Object.assign(
        new OperationError(
          "CONNECTION_REAUTH_REQUIRED",
          `Replace rejected credential scope ${scope?.label ?? "Primary"} before refreshing tools.`,
        ),
        { credentialId: scope?.id ?? null },
      );
    }
    const secret = binding.encryptedCredential
      ? await secrets.decrypt(binding, binding.encryptedCredential)
      : null;
    const [error, tools] = await tryCatch(() => {
      return discoverRemoteTools(
        scopedSettings(binding),
        secret,
        saved.targetRevision,
        signal,
        assertCurrent,
        discoveryBudget,
      );
    });
    if (error) {
      throw Object.assign(error, { credentialId: scope?.id ?? null });
    }
    inventories.push({ scope, tools });
  }
  return inventories;
}
export function mergeCredentialInventories(
  inventories: Awaited<ReturnType<typeof discoverCredentialScopeInventories>>,
) {
  const merged = new Map<
    string,
    Awaited<ReturnType<typeof prepareTools>>[number] & {
      credentialId: string | null;
    }
  >();
  const baseFingerprints = new Map<string, string | null>();
  for (const { scope, tools } of inventories) {
    for (const tool of tools) {
      const old = merged.get(tool.name);
      if (old) {
        // Compare the underlying definition fingerprint before binding a route.
        if (
          !old.available ||
          !tool.available ||
          baseFingerprints.get(tool.name) !== tool.fingerprint
        ) {
          merged.set(tool.name, {
            name: tool.name,
            available: false,
            fingerprint: null,
            reason:
              "Conflicting definitions across credential scopes. Keep different source accounts in separate Connections.",
            credentialId: null,
          });
        }
        continue;
      }
      baseFingerprints.set(tool.name, tool.fingerprint);
      merged.set(tool.name, {
        ...tool,
        credentialId: scope?.id ?? null,
        fingerprint: tool.fingerprint
          ? scopeFingerprint(tool.fingerprint, scope ?? undefined)
          : null,
      });
    }
  }
  if (merged.size > 2000) {
    throw new OperationError(
      "UPSTREAM_INVALID_RESULT",
      "Combined scope inventory exceeds 2,000 tools.",
    );
  }
  return [...merged.values()];
}
export async function discoverCredentialScopes(
  saved: SavedConnection,
  secrets: ReturnType<typeof connectionSecretStore>,
  signal: AbortSignal,
  assertCurrent: () => void,
) {
  const inventories = await discoverCredentialScopeInventories(
    saved,
    secrets,
    signal,
    assertCurrent,
  );
  return mergeCredentialInventories(inventories);
}
export function credentialRoute(
  saved: SavedConnection,
  credentialId: string | null,
) {
  if (credentialId === null) {
    return saved;
  }
  const scope = saved.credentialScopes.find((item) => item.id === credentialId);
  if (scope?.credentialStatus !== "ready") {
    throw new OperationError(
      "CONNECTION_REAUTH_REQUIRED",
      "Replace or remove the rejected credential scope and refresh tools.",
    );
  }
  return scopeBinding(saved, scope);
}
export function rejectCredentialScope(
  db: BetterSQLite3Database,
  saved: SavedConnection,
  credentialId: string,
) {
  const current = db
    .select()
    .from(connection)
    .where(eq(connection.id, saved.id))
    .get();
  const expected = saved.credentialScopes.find(
    (scope) => scope.id === credentialId,
  );
  if (!current || !expected) {
    return;
  }
  db.update(connection)
    .set({
      credentialScopes: current.credentialScopes.map((scope) => {
        return scope.id === credentialId &&
          scope.credentialGeneration === expected.credentialGeneration &&
          scope.credentialRevision === expected.credentialRevision
          ? { ...scope, credentialStatus: "reauth-required" }
          : scope;
      }),
    })
    .where(eq(connection.id, saved.id))
    .run();
}
