import { randomUUID } from "node:crypto";
import {
  connectionConsolidateSchema,
  connectionScopeAddSchema,
  connectionScopeRemoveSchema,
  connectionScopeReplaceSchema,
  isReservedUpstreamHeader,
} from "@patchbay/contracts";
import { OperationError } from "@patchbay/utils";
import { eq, sql } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type { z } from "zod";
import type { BackupFence } from "./backup-fence.js";
import type { connectionSecretStore } from "./connection-secret.js";
import type { createConsumerCoordinator } from "./consumer-coordinator.js";
import { scopeBinding } from "./credential-scopes.js";
import type { OwnerAuthority } from "./owner.js";
import { restoreConnectionGate } from "./restore-repairs.js";
import {
  accessGroupGrant,
  connection,
  connectionCatalog,
  connectionTool,
  type SavedCredentialScope,
} from "./schema.js";

type Saved = typeof connection.$inferSelect;
export function createConnectionScopeManagement<T>(
  db: BetterSQLite3Database,
  secrets: ReturnType<typeof connectionSecretStore>,
  coordinator: ReturnType<typeof createConsumerCoordinator>,
  work: BackupFence,
  summary: (saved: Saved) => T,
) {
  function parse<T>(
    schema: {
      safeParse: (
        input: unknown,
      ) => { success: true; data: T } | { success: false };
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
      .where(eq(connection.id, id))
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
  function permitAddition(saved: Saved, sourceIdentity: string) {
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
    db.update(connection)
      .set({
        credentialScopes: scopes,
        sourceIdentity,
        revision: saved.revision + 1,
        targetRevision: saved.targetRevision + 1,
      })
      .where(eq(connection.id, saved.id))
      .run();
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
      .where(eq(connectionTool.connectionId, saved.id))
      .run();
    return summary({
      ...saved,
      credentialScopes: scopes,
      sourceIdentity,
      revision: saved.revision + 1,
      targetRevision: saved.targetRevision + 1,
    });
  }
  return {
    addScope(authority: OwnerAuthority, input: unknown) {
      return work.run(async () =>
        coordinator.run(() => {
          authority.assert();
          const parsed = connectionScopeAddSchema.safeParse(input);
          if (!parsed.success) {
            throw new OperationError(
              "INPUT_INVALID",
              "Confirm the same source account and supply current settings.",
            );
          }
          const data = parsed.data;
          const saved = selected(data.id, data.revision);
          permitAddition(saved, data.sourceIdentity);
          return db.transaction(() =>
            publish(
              saved,
              [
                ...saved.credentialScopes,
                scope(saved, data.label, data.credential),
              ],
              data.sourceIdentity,
            ),
          );
        }),
      );
    },
    replaceScope(authority: OwnerAuthority, input: unknown) {
      return work.run(async () =>
        coordinator.run(() => {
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
          return db.transaction(() =>
            publish(
              saved,
              saved.credentialScopes.map((item) =>
                item.id === old.id
                  ? scope(saved, old.label, data.credential, old)
                  : item,
              ),
            ),
          );
        }),
      );
    },
    removeScope(authority: OwnerAuthority, input: unknown) {
      return work.run(async () =>
        coordinator.run(() => {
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
          return db.transaction(() =>
            publish(
              saved,
              saved.credentialScopes.filter((item) => item.id !== data.scopeId),
            ),
          );
        }),
      );
    },
    consolidate(authority: OwnerAuthority, input: unknown) {
      return work.run(async () => {
        authority.assert();
        const data = parse(connectionConsolidateSchema, input);
        const saved = selected(data.id, data.revision);
        const source = selected(data.sourceId, data.sourceRevision);
        permitAddition(saved, data.sourceIdentity);
        if (
          saved.id === source.id ||
          source.credentialScopes.length > 0 ||
          source.endpoint !== saved.endpoint ||
          source.network !== saved.network ||
          source.protocolVersion !== saved.protocolVersion ||
          (source.sourceIdentity !== null &&
            source.sourceIdentity !== data.sourceIdentity) ||
          !source.encryptedCredential ||
          db
            .select()
            .from(accessGroupGrant)
            .where(eq(accessGroupGrant.connectionId, source.id))
            .get()
        ) {
          throw new OperationError(
            "INPUT_INVALID",
            "Consolidation requires an ungranted single credential for the exact same endpoint, protocol and declared source account.",
          );
        }
        const secret = await secrets.decrypt(
          source,
          source.encryptedCredential,
        );
        return coordinator.run(() => {
          authority.assert();
          selected(data.id, data.revision);
          selected(data.sourceId, data.sourceRevision);
          permitAddition(saved, data.sourceIdentity);
          if (
            db
              .select()
              .from(accessGroupGrant)
              .where(eq(accessGroupGrant.connectionId, source.id))
              .get()
          ) {
            throw new OperationError(
              "CONNECTION_GRANTED",
              "Remove source grants before consolidation.",
            );
          }
          return db.transaction(() => {
            const credential =
              source.credentialType === "header"
                ? {
                    type: "header" as const,
                    headerName: source.headerName ?? "",
                    secret,
                  }
                : { type: "bearer" as const, secret };
            const result = publish(
              saved,
              [...saved.credentialScopes, scope(saved, data.label, credential)],
              data.sourceIdentity,
            );
            db.delete(connection).where(eq(connection.id, source.id)).run();
            return result;
          });
        });
      });
    },
  };
}
