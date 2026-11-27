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
import {
  assertConnectionAuthority,
  type ConnectionAuthority,
  connectionWorkspaceFilter,
  connectionWorkspaceId,
  requireSharedConnectionManager,
} from "./connection-authority.js";
import type { connectionSecretStore } from "./connection-secret.js";
import { consolidateConnectionPolicy } from "./consolidation-policy.js";
import type { createConsumerCoordinator } from "./consumer-coordinator.js";
import {
  discoverCredentialScopeInventories,
  mergeCredentialInventories,
  scopeBinding,
  scopedSettings,
} from "./credential-scopes.js";
import type { OwnerAuthority } from "./owner.js";
import { discoverRemoteTools } from "./remote-mcp.js";
import { restoreConnectionGate } from "./restore-repairs.js";
import {
  accessGroupGrant,
  botConnectionGrant,
  connection,
  connectionCatalog,
  connectionTool,
  memberConnectionGrant,
  type SavedCredentialScope,
} from "./schema.js";
import {
  assertWorkspaceConnectionActive,
  hasUnownedWorkspaceCredential,
  workspaceConnectionIsPaused,
  workspaceConnectionPaused,
  workspaceCredentialProvenance,
} from "./shared-connection-credentials.js";
import { prepareTools } from "./tool-preparation.js";
import { assertWorkspaceConnectionNetwork } from "./workspace-connection-network.js";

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
  function selected(
    authority: ConnectionAuthority,
    id: string,
    revision: number,
  ) {
    const workspaceId = connectionWorkspaceId(authority);
    if (workspaceId) {
      requireSharedConnectionManager(db, authority, id);
    } else {
      assertConnectionAuthority(authority);
    }
    const saved = db
      .select()
      .from(connection)
      .where(and(eq(connection.id, id), connectionWorkspaceFilter(workspaceId)))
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
    const grants = saved.workspaceId
      ? [
          ...db
            .select({ mode: memberConnectionGrant.mode })
            .from(memberConnectionGrant)
            .where(eq(memberConnectionGrant.connectionId, saved.id))
            .all(),
          ...db
            .select({ mode: botConnectionGrant.mode })
            .from(botConnectionGrant)
            .where(eq(botConnectionGrant.connectionId, saved.id))
            .all(),
        ]
      : db
          .select({ mode: accessGroupGrant.mode })
          .from(accessGroupGrant)
          .where(eq(accessGroupGrant.connectionId, saved.id))
          .all();
    if (!consolidating && grants.some((grant) => grant.mode !== "selected")) {
      throw new OperationError(
        "CONNECTION_GRANTED",
        "Change existing grants to Selected tools before adding authority. Existing clients must not gain new scope silently.",
      );
    }
  }
  function scope(
    authority: ConnectionAuthority,
    saved: Saved,
    label: string,
    credential: z.infer<typeof connectionScopeAddSchema>["credential"],
    existing?: SavedCredentialScope,
  ): SavedCredentialScope {
    if (
      (credential.type !== "bearer" && credential.type !== "header") ||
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
    const provenance = workspaceCredentialProvenance(
      db,
      authority,
      saved,
      record.id,
      record.credentialGeneration,
      { issuer: saved.endpoint },
      credential.teamControl,
    );
    if (provenance) {
      record.provenance = provenance;
    }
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
    const updated = {
      ...saved,
      credentialScopes: scopes,
      sourceIdentity,
      revision: saved.revision + 1,
    };
    updated.workspaceCredentialPaused =
      saved.workspaceCredentialPaused &&
      hasUnownedWorkspaceCredential(db, updated);
    db.update(connection)
      .set({
        credentialScopes: scopes,
        sourceIdentity,
        revision: updated.revision,
        workspaceCredentialPaused: updated.workspaceCredentialPaused,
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
    return summary(updated);
  }
  return {
    addScope(authority: ConnectionAuthority, input: unknown) {
      return work.run(async () => {
        return coordinator.run(() => {
          const data = parse(connectionScopeAddSchema, input);
          const saved = selected(authority, data.id, data.revision);
          assertWorkspaceConnectionActive(db, saved);
          permitAddition(saved, data.sourceIdentity);
          return db.transaction(() => {
            return publish(
              saved,
              [
                ...saved.credentialScopes,
                scope(authority, saved, data.label, data.credential),
              ],
              data.sourceIdentity,
            );
          });
        });
      });
    },
    replaceScope(authority: ConnectionAuthority, input: unknown) {
      return work.run(async () => {
        const data = parse(connectionScopeReplaceSchema, input);
        const saved = selected(authority, data.id, data.revision);
        const old = saved.credentialScopes.find(
          (item) => item.id === data.scopeId,
        );
        if (!old) {
          throw new OperationError(
            "INPUT_INVALID",
            "Credential scope is unavailable.",
          );
        }
        const replacement = scope(
          authority,
          saved,
          old.label,
          data.credential,
          old,
        );
        const assertCurrent = () => {
          const current = selected(authority, saved.id, saved.revision);
          const currentScope = current.credentialScopes.find(
            (item) => item.id === old.id,
          );
          if (
            current.targetRevision !== saved.targetRevision ||
            currentScope?.credentialGeneration !== old.credentialGeneration ||
            currentScope.credentialRevision !== old.credentialRevision
          ) {
            throw new OperationError(
              "CONNECTION_CHANGED",
              "The credential scope changed. Refresh and try again.",
            );
          }
          return current;
        };

        if (workspaceConnectionIsPaused(db, saved)) {
          assertWorkspaceConnectionNetwork(saved.workspaceId, saved, true);
          if (
            replacement.credentialType !== old.credentialType ||
            replacement.headerName !== old.headerName
          ) {
            throw workspaceConnectionPaused();
          }
          const discovery = beginDiscovery();
          try {
            const binding = scopeBinding(saved, replacement);
            const secret = await secrets.decrypt(
              binding,
              replacement.encryptedCredential,
            );
            assertCurrent();
            await discoverRemoteTools(
              scopedSettings(binding),
              secret,
              saved.targetRevision,
              discovery.controller.signal,
              assertCurrent,
            );
          } finally {
            discovery.finish();
          }
        }
        return coordinator.run(() => {
          const current = assertCurrent();
          return db.transaction(() => {
            return publish(
              current,
              current.credentialScopes.map((item) => {
                return item.id === old.id ? replacement : item;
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
          const saved = selected(authority, data.id, data.revision);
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
        const saved = selected(authority, data.id, data.revision);
        const source = selected(authority, data.sourceId, data.sourceRevision);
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
          const added = scope(authority, saved, data.label, credential);
          const candidate = {
            ...saved,
            credentialScopes: [...saved.credentialScopes, added],
          };
          const signal = discovery.controller.signal;
          const assertCurrent = () => {
            authority.assert();
            signal.throwIfAborted();
            const current = selected(authority, data.id, data.revision);
            const currentSource = selected(
              authority,
              data.sourceId,
              data.sourceRevision,
            );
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
