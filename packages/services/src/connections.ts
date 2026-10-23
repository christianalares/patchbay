import { randomUUID } from "node:crypto";
import {
  connectionEditSchema,
  connectionIdSchema,
  connectionSettingsSchema,
  isReservedUpstreamHeader,
} from "@patchbay/contracts";
import { isOperationError, OperationError, tryCatch } from "@patchbay/utils";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { connectionSecretStore } from "./connection-secret.js";
import type { OwnerAuthority } from "./owner.js";
import { discoverRemoteTools } from "./remote-mcp.js";
import {
  accessGroup,
  accessGroupGrant,
  connection,
  connectionTool,
} from "./schema.js";
import { validateTarget } from "./upstream-target.js";

export function createConnectionService(
  db: BetterSQLite3Database,
  key: Buffer,
  installationId: string,
) {
  const secrets = connectionSecretStore(key, installationId);
  const active = new Set<AbortController>();
  let stopping = false;
  function selected(id: string) {
    if (
      !connectionIdSchema.safeParse({
        id,
      }).success
    ) {
      throw inputInvalid();
    }

    const saved = db
      .select()
      .from(connection)
      .where(eq(connection.id, id))
      .get();
    if (!saved) {
      throw new OperationError(
        "CONNECTION_UNAVAILABLE",
        "This Connection is unavailable. Refresh the Connections list.",
      );
    }

    return saved;
  }
  function settingsFrom(saved: typeof connection.$inferSelect) {
    return connectionSettingsSchema.parse({
      name: saved.name,
      providerName: saved.providerName,
      endpoint: saved.endpoint,
      network: saved.network,
      allowPlaintextCredentials: saved.allowPlaintextCredentials,
      protocolVersion: saved.protocolVersion,
      credential: {
        type: saved.credentialType,
        ...(saved.headerName
          ? {
              headerName: saved.headerName,
            }
          : {}),
      },
    });
  }
  function configured(
    input: unknown,
    existing?: typeof connection.$inferSelect,
  ) {
    const parsed = connectionSettingsSchema.safeParse(input);
    if (!parsed.success) {
      throw inputInvalid();
    }

    const settings = parsed.data;
    const credential = settings.credential;
    validateTarget(settings, credential.type !== "none");
    if (
      credential.type === "header" &&
      isReservedUpstreamHeader(credential.headerName)
    ) {
      throw new OperationError(
        "INPUT_INVALID",
        "Choose a fixed non-reserved API key header name.",
      );
    }

    const headerName =
      credential.type === "header" ? credential.headerName : null;
    const bindingChanged =
      existing &&
      (existing.endpoint !== settings.endpoint ||
        existing.network !== settings.network ||
        existing.protocolVersion !== settings.protocolVersion ||
        existing.credentialType !== credential.type ||
        existing.headerName !== headerName);
    const replacing =
      credential.type !== "none" && credential.secret !== undefined;
    if (
      credential.type !== "none" &&
      !replacing &&
      (!existing?.encryptedCredential || bindingChanged)
    ) {
      throw new OperationError(
        "CREDENTIAL_REQUIRED",
        "Supply a credential for the selected endpoint, protocol and header. Leave it blank only to retain an unchanged saved binding.",
      );
    }

    const targetChanged =
      !!bindingChanged ||
      replacing ||
      (existing?.credentialType !== undefined &&
        existing.credentialType !== credential.type);
    const saved = {
      id: existing?.id ?? randomUUID(),
      name: settings.name,
      providerName: settings.providerName,
      endpoint: settings.endpoint,
      network: settings.network,
      allowPlaintextCredentials: settings.allowPlaintextCredentials,
      protocolVersion: settings.protocolVersion,
      credentialType: credential.type,
      headerName,
      credentialStatus:
        targetChanged || !existing ? "ready" : existing.credentialStatus,
      encryptedCredential:
        credential.type === "none"
          ? null
          : (existing?.encryptedCredential ?? null),
      credentialGeneration:
        (existing?.credentialGeneration ?? 0) +
        (existing ? (targetChanged ? 1 : 0) : 1),
      revision: (existing?.revision ?? 0) + 1,
      targetRevision:
        (existing?.targetRevision ?? 0) +
        (existing ? (targetChanged ? 1 : 0) : 1),
    };
    if (credential.type !== "none" && credential.secret !== undefined) {
      saved.encryptedCredential = secrets.encrypt(saved, credential.secret);
    }

    return {
      saved,
      targetChanged,
    };
  }
  function summary(saved: typeof connection.$inferSelect) {
    const { credential, ...settings } = settingsFrom(saved);
    return {
      ...settings,
      id: saved.id,
      revision: saved.revision,
      credential: {
        type: credential.type,
        headerName: saved.headerName,
        configured: saved.encryptedCredential !== null,
        status: saved.credentialStatus,
      },
    };
  }
  function assertRevision(id: string, revision: number) {
    const saved = selected(id);
    if (saved.revision !== revision) {
      throw new OperationError(
        "CONNECTION_CHANGED",
        "The Connection changed. Refresh its settings and try again.",
      );
    }

    return saved;
  }

  return {
    stop() {
      stopping = true;
      for (const controller of active) {
        controller.abort();
      }
    },
    list(authority: OwnerAuthority) {
      authority.assert();
      return db
        .select()
        .from(connection)
        .orderBy(connection.id)
        .all()
        .map(summary);
    },
    inspect(authority: OwnerAuthority, id: string) {
      authority.assert();
      const saved = selected(id);
      const tools = db
        .select({
          id: connectionTool.id,
          name: connectionTool.name,
          available: connectionTool.available,
          fingerprint: connectionTool.fingerprint,
          reason: connectionTool.reason,
        })
        .from(connectionTool)
        .where(eq(connectionTool.connectionId, id))
        .orderBy(connectionTool.name)
        .all();
      return {
        ...summary(saved),
        tools,
      };
    },
    create(authority: OwnerAuthority, input: unknown) {
      authority.assert();
      const { saved } = configured(input);
      authority.assert();
      db.insert(connection).values(saved).run();
      return summary(saved);
    },
    edit(authority: OwnerAuthority, input: unknown) {
      authority.assert();
      const parsed = connectionEditSchema.safeParse(input);
      if (!parsed.success) {
        throw inputInvalid();
      }

      const { id, revision, ...settings } = parsed.data;
      const existing = assertRevision(id, revision);
      const { saved, targetChanged } = configured(settings, existing);
      db.transaction((tx) => {
        authority.assert();
        assertRevision(id, revision);
        tx.update(connection).set(saved).where(eq(connection.id, id)).run();
        if (targetChanged) {
          tx.update(connectionTool)
            .set({
              available: false,
              fingerprint: null,
              reason: "Connection target or credential changed. Probe again.",
            })
            .where(eq(connectionTool.connectionId, id))
            .run();
        }
      });

      return summary(saved);
    },
    remove(authority: OwnerAuthority, id: string, revision: number) {
      authority.assert();
      db.transaction((tx) => {
        authority.assert();
        assertRevision(id, revision);
        tx.update(accessGroup)
          .set({ revision: sql`${accessGroup.revision} + 1` })
          .where(
            inArray(
              accessGroup.id,
              tx
                .select({ id: accessGroupGrant.groupId })
                .from(accessGroupGrant)
                .where(eq(accessGroupGrant.connectionId, id)),
            ),
          )
          .run();
        tx.delete(connection).where(eq(connection.id, id)).run();
      });
      return {
        removed: true as const,
        connectionId: id,
      };
    },
    async probe(authority: OwnerAuthority, id: string) {
      authority.assert();
      const saved = selected(id);
      if (saved.credentialStatus !== "ready") {
        throw reauthRequired();
      }

      const settings = settingsFrom(saved);
      const secret = saved.encryptedCredential
        ? await secrets.decrypt(saved, saved.encryptedCredential)
        : null;
      if (stopping || active.size >= 2) {
        throw new OperationError(
          "SERVER_BUSY",
          "Connection probes are busy or stopping. Retry shortly.",
        );
      }

      const controller = new AbortController();
      const timer = setTimeout(() => {
        return controller.abort();
      }, 10_000);
      active.add(controller);
      try {
        const assertCurrent = () => {
          authority.assert();
          if (assertRevision(id, saved.revision).credentialStatus !== "ready") {
            throw reauthRequired();
          }
          controller.signal.throwIfAborted();
        };
        const [error, tools] = await tryCatch(() => {
          return discoverRemoteTools(
            settings,
            secret,
            saved.targetRevision,
            controller.signal,
            assertCurrent,
          );
        });

        if (error) {
          authority.assert();
          assertRevision(id, saved.revision);
          db.transaction((tx) => {
            if (
              isOperationError(error) &&
              error.code === "CONNECTION_REAUTH_REQUIRED"
            ) {
              tx.update(connection)
                .set({
                  credentialStatus: "reauth-required",
                })
                .where(eq(connection.id, id))
                .run();
            }
            tx.update(connectionTool)
              .set({
                available: false,
                reason:
                  "Discovery failed. Probe again or replace rejected credentials.",
              })
              .where(eq(connectionTool.connectionId, id))
              .run();
          });
          throw error;
        }
        assertCurrent();
        const observed = db.transaction((tx) => {
          tx.update(connectionTool)
            .set({
              available: false,
              reason: "No longer advertised by the upstream.",
            })
            .where(eq(connectionTool.connectionId, id))
            .run();
          return tools.map((tool) => {
            const existing = tx
              .select()
              .from(connectionTool)
              .where(
                and(
                  eq(connectionTool.connectionId, id),
                  eq(connectionTool.name, tool.name),
                ),
              )
              .get();
            const record = {
              ...tool,
              id: existing?.id ?? randomUUID(),
              connectionId: id,
            };
            tx.insert(connectionTool)
              .values(record)
              .onConflictDoUpdate({
                target: connectionTool.id,
                set: tool,
              })
              .run();
            return {
              id: record.id,
              name: tool.name,
              available: tool.available,
              fingerprint: tool.fingerprint,
              reason: tool.reason,
            };
          });
        });

        return {
          connectionId: id,
          tools: observed,
        };
      } finally {
        clearTimeout(timer);
        controller.abort();
        active.delete(controller);
      }
    },
  };
}

function inputInvalid() {
  return new OperationError(
    "INPUT_INVALID",
    "Enter valid Connection settings, a supported protocol revision and a fixed credential profile.",
  );
}

function reauthRequired() {
  return new OperationError(
    "CONNECTION_REAUTH_REQUIRED",
    "The upstream rejected this Connection credential. Explicitly replace it before probing again.",
  );
}
