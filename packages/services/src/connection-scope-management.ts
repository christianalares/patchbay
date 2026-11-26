import { randomUUID } from "node:crypto";
import {
  connectionConsolidateSchema,
  connectionScopeAddSchema,
  connectionScopeRemoveSchema,
  connectionScopeReplaceSchema,
  isReservedUpstreamHeader,
} from "@patchbay/contracts";
import { OperationError } from "@patchbay/utils";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type { z } from "zod";
import type { BackupFence } from "./backup-fence.js";
import { connectionWorkspaceFilter } from "./connection-authority.js";
import type { connectionSecretStore } from "./connection-secret.js";
import { consolidateConnectionPolicy } from "./consolidation-policy.js";
import type { createConsumerCoordinator } from "./consumer-coordinator.js";
import {
  discoverCredentialScopeInventories,
  mergeCredentialInventories,
  scopeBinding,
} from "./credential-scopes.js";
import type { OwnerAuthority } from "./owner.js";
import { restoreConnectionGate } from "./restore-repairs.js";
import {
  accessGroupGrant,
  connection,
  connectionCatalog,
  connectionTool,
  type SavedCredentialScope,
} from "./schema.js";
import { prepareTools } from "./tool-preparation.js";

type Saved = typeof connection.$inferSelect;
export function createConnectionScopeManagement<T>(
  db: BetterSQLite3Database,
  secrets: ReturnType<typeof connectionSecretStore>,
  coordinator: ReturnType<typeof createConsumerCoordinator>,
  work: BackupFence,
  summary: (saved: Saved) => T,
  beginDiscovery: () => { controller: AbortController; finish: () => void },
) {
  function parse<T>(
    schema: {
      safeParse: (input: unknown) =>
        | {
            success: true;
            data: T;
          }
        | {
            success: false;
          };
    },
    input: unknown,
  ) {
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
      throw new OperationError(
        "INPUT_INVALID",
        "Supply valid credential scope settings and confirm the declared source.",
      );
    }
    return parsed.data;
  }
  function selected(id: string, revision: number) {
    const saved = db
      .select()
      .from(connection)
      .where(and(eq(connection.id, id), connectionWorkspaceFilter(null)))
      .get();
    if (!saved || saved.revision !== revision) {
      throw new OperationError(
        "CONNECTION_CHANGED",
        "The Connection changed. Refresh and try again.",
      );
    }
    restoreConnectionGate(db, id, "setup");
    if (
      saved.adapter !== "remote-mcp" ||
      !["bearer", "header"].includes(saved.credentialType) ||
      db
        .select()
        .from(connectionCatalog)
        .where(eq(connectionCatalog.connectionId, id))
        .get()
    ) {
      throw new OperationError(
        "INPUT_INVALID",
        "Credential scopes require an unpinned static MCP Connection.",
      );
    }
    return saved;
  }
  function permitAddition(
    saved: Saved,
    sourceIdentity: string,
    consolidating = false,
  ) {
    if (
      saved.credentialScopes.length >= 7 ||
      (saved.sourceIdentity !== null && saved.sourceIdentity !== sourceIdentity)
    ) {
      throw new OperationError(
        "INPUT_INVALID",
        "Use one declared source account and at most eight credential scopes per Connection.",
      );
    }
    if (
      !consolidating &&
      db
        .select()
        .from(accessGroupGrant)
        .where(eq(accessGroupGrant.connectionId, saved.id))
        .all()
        .some((grant) => grant.mode !== "selected")
    ) {
      throw new OperationError(
        "CONNECTION_GRANTED",
        "Change existing grants to Selected tools before adding authority. Existing clients must not gain new scope silently.",
      );
    }
  }
  function scope(
    saved: Saved,
    label: string,
    credential: z.infer<typeof connectionScopeAddSchema>["credential"],
    existing?: SavedCredentialScope,
  ): SavedCredentialScope {
    if (
      !["bearer", "header"].includes(credential.type) ||
      !("secret" in credential) ||
      !credential.secret ||
      (credential.type === "header" &&
        isReservedUpstreamHeader(credential.headerName))
    ) {
      throw new OperationError(
        "CREDENTIAL_REQUIRED",
        "Supply one Bearer token or a non-reserved API key header for this scope.",
      );
    }
    const record: SavedCredentialScope = {
      id: existing?.id ?? randomUUID(),
      label,
      credentialType: credential.type === "header" ? "header" : "bearer",
      headerName: credential.type === "header" ? credential.headerName : null,
      encryptedCredential: "",
      credentialGeneration: (existing?.credentialGeneration ?? 0) + 1,
      credentialRevision: (existing?.credentialRevision ?? 0) + 1,
      credentialStatus: "ready",
    };
    record.encryptedCredential = secrets.encrypt(
      scopeBinding(saved, record),
      credential.secret,
    );
    return record;
  }
  function publish(
    saved: Saved,
    scopes: SavedCredentialScope[],
    sourceIdentity = saved.sourceIdentity,
  ) {
    const changedScopes = saved.credentialScopes
      .filter((old) => {
        return !scopes.some((current) => {
          return (
            current.id === old.id &&
            current.credentialGeneration === old.credentialGeneration
          );
        });
      })
      .map((scope) => scope.id);
    db.update(connection)
      .set({
        credentialScopes: scopes,
        sourceIdentity,
        revision: saved.revision + 1,
      })
      .where(eq(connection.id, saved.id))
      .run();
    if (changedScopes.length > 0) {
      db.update(connectionTool)
        .set({
          available: false,
          fingerprint: null,
          definition: null,
          credentialId: null,
          observationRevision: sql`${connectionTool.observationRevision}+1`,
          reason:
            "Credential scopes changed. Refresh tools and review permissions.",
        })
        .where(
          and(
            eq(connectionTool.connectionId, saved.id),
            inArray(connectionTool.credentialId, changedScopes),
          ),
        )
        .run();
    }
    return summary({
      ...saved,
      credentialScopes: scopes,
      sourceIdentity,
      revision: saved.revision + 1,
    });
  }
  return {
    addScope(authority: OwnerAuthority, input: unknown) {
      return work.run(async () => {
        return coordinator.run(() => {
          authority.assert();
          const data = parse(connectionScopeAddSchema, input);
          const saved = selected(data.id, data.revision);
          permitAddition(saved, data.sourceIdentity);
          return db.transaction(() => {
            return publish(
              saved,
              [
                ...saved.credentialScopes,
                scope(saved, data.label, data.credential),
              ],
              data.sourceIdentity,
            );
          });
        });
      });
    },
    replaceScope(authority: OwnerAuthority, input: unknown) {
      return work.run(async () => {
        return coordinator.run(() => {
          authority.assert();
          const data = parse(connectionScopeReplaceSchema, input);
          const saved = selected(data.id, data.revision);
          const old = saved.credentialScopes.find(
            (scope) => scope.id === data.scopeId,
          );
          if (!old) {
            throw new OperationError(
              "INPUT_INVALID",
              "Credential scope is unavailable.",
            );
          }
          return db.transaction(() => {
            return publish(
              saved,
              saved.credentialScopes.map((item) => {
                return item.id === old.id
                  ? scope(saved, old.label, data.credential, old)
                  : item;
              }),
            );
          });
        });
      });
    },
    removeScope(authority: OwnerAuthority, input: unknown) {
      return work.run(async () => {
        return coordinator.run(() => {
          authority.assert();
          const data = parse(connectionScopeRemoveSchema, input);
          const saved = selected(data.id, data.revision);
          if (
            !saved.credentialScopes.some((scope) => scope.id === data.scopeId)
          ) {
            throw new OperationError(
              "INPUT_INVALID",
              "Credential scope is unavailable.",
            );
          }
          return db.transaction(() => {
            return publish(
              saved,
              saved.credentialScopes.filter((item) => item.id !== data.scopeId),
            );
          });
        });
      });
    },
    consolidate(authority: OwnerAuthority, input: unknown) {
      return work.run(async () => {
        authority.assert();
        const data = parse(connectionConsolidateSchema, input);
        const saved = selected(data.id, data.revision);
        const source = selected(data.sourceId, data.sourceRevision);
        permitAddition(saved, data.sourceIdentity, true);
        if (
          saved.id === source.id ||
          source.credentialScopes.length > 0 ||
          source.endpoint !== saved.endpoint ||
          source.network !== saved.network ||
          source.protocolVersion !== saved.protocolVersion ||
          (source.sourceIdentity !== null &&
            source.sourceIdentity !== data.sourceIdentity) ||
          !source.encryptedCredential
        ) {
          throw new OperationError(
            "INPUT_INVALID",
            "Consolidation requires a single credential for the exact same endpoint, protocol and declared source account or service installation.",
          );
        }
        const discovery = beginDiscovery();
        try {
          const secret = await secrets.decrypt(
            source,
            source.encryptedCredential,
          );
          const credential =
            source.credentialType === "header"
              ? {
                  type: "header" as const,
                  headerName: source.headerName ?? "",
                  secret,
                }
              : { type: "bearer" as const, secret };
          const added = scope(saved, data.label, credential);
          const candidate = {
            ...saved,
            credentialScopes: [...saved.credentialScopes, added],
          };
          const signal = discovery.controller.signal;
          const assertCurrent = () => {
            authority.assert();
            signal.throwIfAborted();
            const current = selected(data.id, data.revision);
            const currentSource = selected(data.sourceId, data.sourceRevision);
            if (
              current.credentialStatus !== "ready" ||
              currentSource.credentialStatus !== "ready" ||
              current.credentialGeneration !== saved.credentialGeneration ||
              current.credentialRevision !== saved.credentialRevision ||
              currentSource.credentialGeneration !==
                source.credentialGeneration ||
              currentSource.credentialRevision !== source.credentialRevision ||
              JSON.stringify(current.credentialScopes) !==
                JSON.stringify(saved.credentialScopes)
            ) {
              throw new OperationError(
                "CONNECTION_CHANGED",
                "A credential changed during consolidation. Refresh and try again.",
              );
            }
          };
          const inventories = await discoverCredentialScopeInventories(
            candidate,
            secrets,
            signal,
            assertCurrent,
          );
          const sourceInventory = inventories.find(
            (inventory) => inventory.scope?.id === added.id,
          );
          if (!sourceInventory) {
            throw new OperationError(
              "INTERNAL_ERROR",
              "Consolidation inventory is unavailable.",
            );
          }
          const sourceTools = await prepareTools(
            sourceInventory.tools.map((tool) => {
              return (
                tool.definition ?? {
                  name: tool.name,
                  unavailableReason: tool.reason ?? "Unavailable definition",
                }
              );
            }),
            source.targetRevision,
            signal,
            source.headerName ?? "Authorization",
          );
          const targetTools = mergeCredentialInventories(
            inventories.filter((inventory) => inventory.scope?.id !== added.id),
          );
          const mergedTools = mergeCredentialInventories(inventories);
          return await coordinator.run(() => {
            assertCurrent();
            permitAddition(saved, data.sourceIdentity, true);
            return db.transaction(() => {
              publish(saved, candidate.credentialScopes, data.sourceIdentity);
              const policy = consolidateConnectionPolicy(
                db,
                saved.id,
                source.id,
                targetTools,
                sourceTools,
                mergedTools,
                added.id,
              );
              db.delete(connection).where(eq(connection.id, source.id)).run();
              return {
                ...summary({
                  ...candidate,
                  sourceIdentity: data.sourceIdentity,
                  revision: saved.revision + 1,
                }),
                consolidation: policy,
              };
            });
          });
        } finally {
          discovery.finish();
        }
      });
    },
  };
}
