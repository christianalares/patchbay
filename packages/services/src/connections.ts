import { randomUUID } from "node:crypto";
import {
  connectionEditSchema,
  connectionIdSchema,
  connectionSettingsSchema,
  isReservedUpstreamHeader,
  openapiImportSchema,
} from "@patchbay/contracts";
import { isOperationError, OperationError, tryCatch } from "@patchbay/utils";
import { eq, inArray, sql } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { connectionCatalogStatus } from "./catalog-connection.js";
import type { CatalogPin } from "./catalog-state.js";
import { connectionSecretStore } from "./connection-secret.js";
import type { OwnerAuthority } from "./owner.js";
import { discoverRemoteTools } from "./remote-mcp.js";
import {
  accessGroup,
  accessGroupGrant,
  connection,
  connectionCatalog,
  connectionTool,
} from "./schema.js";
import { installToolObservation } from "./tool-observations.js";
import { prepareOpenapi } from "./tool-preparation.js";
import { validateTarget } from "./upstream-target.js";

export function createConnectionService(
  db: BetterSQLite3Database,
  key: Buffer,
  installationId: string,
  coordinator: ReturnType<
    typeof import("./consumer-coordinator.js").createConsumerCoordinator
  >,
  upstreamOAuth: ReturnType<
    typeof import("./upstream-oauth.js").createUpstreamOAuthService
  >,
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
      adapter: saved.adapter,
      securityScheme: saved.securityScheme,
      securitySelections: saved.securitySelections,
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
      (existing.adapter !== settings.adapter ||
        existing.securityScheme !== settings.securityScheme ||
        existing.endpoint !== settings.endpoint ||
        existing.network !== settings.network ||
        existing.protocolVersion !== settings.protocolVersion ||
        existing.credentialType !== credential.type ||
        existing.headerName !== headerName);
    const replacing =
      credential.type !== "none" &&
      credential.type !== "oauth" &&
      credential.secret !== undefined;
    if (
      credential.type !== "none" &&
      credential.type !== "oauth" &&
      !replacing &&
      (!existing?.encryptedCredential || bindingChanged)
    ) {
      throw new OperationError(
        "CREDENTIAL_REQUIRED",
        "Supply a credential for the selected endpoint, protocol and header. Leave it blank only to retain an unchanged saved binding.",
      );
    }

    const credentialChanged =
      !!bindingChanged ||
      replacing ||
      (existing?.credentialType !== undefined &&
        existing.credentialType !== credential.type);
    const targetChanged =
      credentialChanged ||
      JSON.stringify(existing?.securitySelections ?? {}) !==
        JSON.stringify(settings.securitySelections);
    const saved = {
      id: existing?.id ?? randomUUID(),
      openapiDocument:
        existing?.adapter === settings.adapter
          ? existing.openapiDocument
          : null,
      adapter: settings.adapter,
      securityScheme: settings.securityScheme,
      securitySelections: settings.securitySelections,
      name: settings.name,
      providerName: settings.providerName,
      endpoint: settings.endpoint,
      network: settings.network,
      allowPlaintextCredentials: settings.allowPlaintextCredentials,
      protocolVersion: settings.protocolVersion,
      credentialType: credential.type,
      headerName,
      credentialStatus:
        credentialChanged || !existing
          ? credential.type === "oauth"
            ? "reauth-required"
            : "ready"
          : existing.credentialStatus,
      encryptedCredential:
        credential.type === "none" ||
        (credential.type === "oauth" && existing?.credentialType !== "oauth")
          ? null
          : (existing?.encryptedCredential ?? null),
      credentialRevision:
        (existing?.credentialRevision ?? 0) +
        (credentialChanged || !existing ? 1 : 0),
      oauthBinding: existing?.oauthBinding ?? null,
      oauthRefreshPending: existing?.oauthRefreshPending ?? false,
      credentialGeneration:
        (existing?.credentialGeneration ?? 0) +
        (existing ? (credentialChanged ? 1 : 0) : 1),
      revision: (existing?.revision ?? 0) + 1,
      targetRevision:
        (existing?.targetRevision ?? 0) +
        (existing ? (targetChanged ? 1 : 0) : 1),
    };
    if (
      credential.type !== "none" &&
      credential.type !== "oauth" &&
      credential.secret !== undefined
    ) {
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
      catalog: connectionCatalogStatus(db, saved.id),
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

  const operations = {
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
    async importOpenapi(authority: OwnerAuthority, input: unknown) {
      authority.assert();
      const parsed = openapiImportSchema.safeParse(input);
      if (
        !parsed.success ||
        Buffer.byteLength(parsed.data.document) > 4 * 1024 * 1024
      ) {
        throw new OperationError(
          "OPENAPI_INVALID",
          "Supply a strict JSON OpenAPI description of at most 4 MiB.",
        );
      }
      const { id, revision, document } = parsed.data;
      const saved = assertRevision(id, revision);
      if (saved.adapter !== "openapi") {
        throw new OperationError(
          "OPENAPI_INVALID",
          "Choose an OpenAPI Connection before importing a description.",
        );
      }
      const tools = await prepareOpenapi(
        document,
        settingsFrom(saved),
        saved.targetRevision,
        AbortSignal.timeout(10_000),
        saved.credentialType === "oauth"
          ? upstreamOAuth.profile(saved)
          : undefined,
      );
      return coordinator.run(() => {
        authority.assert();
        assertRevision(id, revision);
        db.transaction(() => {
          db.update(connection)
            .set({ openapiDocument: document, revision: revision + 1 })
            .where(eq(connection.id, id))
            .run();
          installToolObservation(db, id, tools);
        });
        return summary(selected(id));
      });
    },
    async probe(authority: OwnerAuthority, id: string) {
      authority.assert();
      let saved = selected(id);
      if (saved.credentialStatus !== "ready") {
        throw reauthRequired();
      }

      const settings = settingsFrom(saved);
      const oauthSnapshot =
        saved.credentialType === "oauth"
          ? await upstreamOAuth.acquire(
              saved,
              AbortSignal.timeout(10_000),
              () => {
                authority.assert();
                assertRevision(id, saved.revision);
              },
            )
          : null;
      saved = oauthSnapshot?.saved ?? saved;
      const secret = oauthSnapshot
        ? oauthSnapshot.secret
        : saved.encryptedCredential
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
          if (
            assertRevision(id, saved.revision).credentialStatus !== "ready" ||
            assertRevision(id, saved.revision).credentialRevision !==
              saved.credentialRevision ||
            assertRevision(id, saved.revision).oauthRefreshPending
          ) {
            throw reauthRequired();
          }
          controller.signal.throwIfAborted();
        };
        const [error, tools] = await tryCatch(() => {
          if (saved.adapter === "openapi") {
            return prepareOpenapi(
              saved.openapiDocument ?? "",
              settings,
              saved.targetRevision,
              controller.signal,
              saved.credentialType === "oauth"
                ? upstreamOAuth.profile(saved)
                : undefined,
            );
          }
          return discoverRemoteTools(
            settings,
            secret,
            saved.targetRevision,
            controller.signal,
            assertCurrent,
          );
        });

        if (error) {
          await coordinator.run(() => {
            authority.assert();
            const latest = assertRevision(id, saved.revision);
            if (latest.credentialRevision !== saved.credentialRevision) {
              return;
            }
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
          });
          throw error;
        }
        assertCurrent();
        const observed = await coordinator.run(() => {
          assertCurrent();
          return installToolObservation(db, id, tools);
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
  return {
    ...operations,
    createPinned(
      authority: OwnerAuthority,
      input: unknown,
      snapshot: CatalogPin,
      document: string | null,
      assertCurrent: () => void,
    ) {
      return coordinator.run(() => {
        authority.assert();
        assertCurrent();
        const { saved } = configured(input);
        db.transaction(() => {
          db.insert(connection)
            .values({ ...saved, openapiDocument: document })
            .run();
          db.insert(connectionCatalog)
            .values({ connectionId: saved.id, snapshot })
            .run();
        });
        return summary({ ...saved, openapiDocument: document });
      });
    },
    create(authority: OwnerAuthority, input: unknown) {
      return coordinator.run(() => operations.create(authority, input));
    },
    edit(authority: OwnerAuthority, input: unknown) {
      return coordinator.run(() => operations.edit(authority, input));
    },
    remove(authority: OwnerAuthority, id: string, revision: number) {
      return coordinator.run(() => operations.remove(authority, id, revision));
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
