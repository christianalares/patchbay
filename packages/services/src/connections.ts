import { randomUUID } from "node:crypto";
import {
  connectionEditSchema,
  connectionIdSchema,
  connectionSettingsSchema,
  isReservedUpstreamHeader,
  openapiImportSchema,
  slackSessionImportSchema,
} from "@patchbay/contracts";
import { isOperationError, OperationError, tryCatch } from "@patchbay/utils";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type { BackupFence } from "./backup-fence.js";
import { connectionCatalogStatus } from "./catalog-connection.js";
import type { CatalogPin } from "./catalog-state.js";
import {
  assertConnectionAuthority,
  type ConnectionAuthority,
  connectionWorkspaceFilter,
  connectionWorkspaceId,
} from "./connection-authority.js";
import { discoverConnectionTools } from "./connection-discovery.js";
import { createConnectionScopeManagement } from "./connection-scope-management.js";
import { connectionSecretStore } from "./connection-secret.js";
import {
  availableConnectionShortcutName,
  connectionShortcutNameConflict,
  isConnectionShortcutNameConstraint,
} from "./connection-shortcut-name.js";
import { discoverCredentialScopes, scopeBinding } from "./credential-scopes.js";
import { openapiRepairVerifier } from "./openapi-repair.js";
import type { OwnerAuthority } from "./owner.js";
import {
  restoreConnectionGate,
  restoreConnectionRepair,
  restoredConnectionVerified,
} from "./restore-repairs.js";
import {
  accessGroup,
  accessGroupGrant,
  connection,
  connectionCatalog,
  connectionTool,
  upstreamOAuthAttempt,
  upstreamOAuthSetup,
} from "./schema.js";
import {
  assertWorkspaceConnectionActive,
  hasUnownedWorkspaceCredential,
  workspaceConnectionIsPaused,
  workspaceConnectionPaused,
  workspaceCredentialProvenance,
} from "./shared-connection-credentials.js";
import { discoverSlackTools, validateSlackWorkspace } from "./slack-session.js";
import { installToolObservation } from "./tool-observations.js";
import { observedTool } from "./tool-policy.js";
import { prepareOpenapi } from "./tool-preparation.js";
import { assertTargetResolvable, validateTarget } from "./upstream-target.js";
import { assertWorkspaceConnectionNetwork } from "./workspace-connection-network.js";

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
  work: BackupFence,
  slackDevelopment = false,
) {
  const secrets = connectionSecretStore(key, installationId);
  const active = new Set<AbortController>();
  let stopping = false;
  function beginDiscovery() {
    if (stopping || active.size >= 2) {
      throw new OperationError(
        "SERVER_BUSY",
        "Connection discovery is busy or stopping. Retry shortly.",
      );
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, 10000);
    active.add(controller);
    return {
      controller,
      finish: () => {
        clearTimeout(timer);
        controller.abort();
        active.delete(controller);
      },
    };
  }
  function selected(id: string, workspaceId: string | null = null) {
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
      .where(and(eq(connection.id, id), connectionWorkspaceFilter(workspaceId)))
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
  function saveNamedConnection(
    saved: typeof connection.$inferSelect,
    mode: "insert" | "update",
  ) {
    // Re-derive on publication because a Workspace prefix may have changed.
    const shortcutName = availableConnectionShortcutName(
      db,
      saved.name,
      saved.id,
      saved.workspaceId,
    );
    const values = { ...saved, shortcutName };
    // Throw synchronously so the enclosing SQLite transaction rolls back.
    try {
      if (mode === "update") {
        db.update(connection)
          .set(values)
          .where(eq(connection.id, saved.id))
          .run();
      } else {
        db.insert(connection).values(values).run();
      }
    } catch (error) {
      if (isConnectionShortcutNameConstraint(error)) {
        throw connectionShortcutNameConflict(
          saved.workspaceId ? shortcutName : undefined,
        );
      }
      throw error;
    }
  }
  function configured(
    input: unknown,
    existing?: typeof connection.$inferSelect,
    workspaceId: string | null = existing?.workspaceId ?? null,
    slackImport = false,
  ) {
    const parsed = connectionSettingsSchema.safeParse(input);
    if (!parsed.success) {
      throw inputInvalid();
    }

    const settings = parsed.data;
    assertWorkspaceConnectionNetwork(workspaceId, settings);
    const credential = settings.credential;
    if (
      (settings.adapter === "slack-browser") !==
      (credential.type === "slack-session")
    ) {
      throw inputInvalid();
    }
    if (settings.adapter === "slack-browser") {
      if (credential.type !== "slack-session") {
        throw inputInvalid();
      }
      validateSlackWorkspace(settings, slackDevelopment);
      if (
        !slackImport &&
        (!existing ||
          credential.secret !== undefined ||
          existing.endpoint !== settings.endpoint ||
          existing.adapter !== settings.adapter ||
          existing.network !== settings.network ||
          existing.protocolVersion !== settings.protocolVersion ||
          existing.allowPlaintextCredentials !==
            settings.allowPlaintextCredentials ||
          existing.securityScheme !== settings.securityScheme ||
          JSON.stringify(existing.securitySelections) !==
            JSON.stringify(settings.securitySelections))
      ) {
        throw new OperationError(
          "SLACK_IMPORT_REQUIRED",
          "Use the SlackCLI workspace import to connect or reconnect Slack. The imported workspace and user are verified before saving.",
        );
      }
    }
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
    const id = existing?.id ?? randomUUID();
    const shortcutName = availableConnectionShortcutName(
      db,
      settings.name,
      id,
      workspaceId,
    );
    const saved: typeof connection.$inferSelect = {
      id,
      workspaceId,
      workspaceCredentialPaused: existing?.workspaceCredentialPaused ?? false,
      workspaceCredentialProvenance: credentialChanged
        ? null
        : (existing?.workspaceCredentialProvenance ?? null),
      sourceIdentity: existing?.sourceIdentity ?? null,
      credentialScopes: existing?.credentialScopes ?? [],
      openapiDocument:
        existing?.adapter === settings.adapter
          ? existing.openapiDocument
          : null,
      adapter: settings.adapter,
      securityScheme: settings.securityScheme,
      securitySelections: settings.securitySelections,
      name: settings.name,
      shortcutName,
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
      settings,
      targetChanged,
    };
  }
  function recordStaticCredential(
    authority: ConnectionAuthority,
    saved: typeof connection.$inferSelect,
    input: ReturnType<typeof connectionSettingsSchema.parse>,
    existing?: typeof connection.$inferSelect,
  ) {
    const credential = input.credential;
    const teamControl =
      "teamControl" in credential ? credential.teamControl : undefined;
    const replacing = "secret" in credential && credential.secret !== undefined;
    if (teamControl && !replacing) {
      throw new OperationError(
        "CREDENTIAL_REQUIRED",
        "Supply the credential when confirming independent team control.",
      );
    }
    if (!replacing) {
      return;
    }
    saved.workspaceCredentialProvenance = workspaceCredentialProvenance(
      db,
      authority,
      saved,
      null,
      saved.credentialGeneration,
      { issuer: saved.endpoint },
      teamControl,
    );
    if (existing && workspaceConnectionIsPaused(db, existing)) {
      saved.workspaceCredentialPaused = hasUnownedWorkspaceCredential(
        db,
        saved,
      );
    }
  }
  function summary(saved: typeof connection.$inferSelect) {
    const { credential, ...settings } = settingsFrom(saved);
    return {
      ...settings,
      catalog: connectionCatalogStatus(db, saved.id),
      sourceIdentity: saved.sourceIdentity,
      paused: workspaceConnectionIsPaused(db, saved),
      credentialScopes: saved.credentialScopes.map(
        ({
          encryptedCredential: _encrypted,
          provenance: _provenance,
          ...scope
        }) => ({
          ...scope,
          configured: true,
        }),
      ),
      id: saved.id,
      ...(saved.workspaceId
        ? {
            workspaceId: saved.workspaceId,
            restoreState: restoreConnectionRepair(db, saved.id)?.state ?? null,
          }
        : {}),
      revision: saved.revision,
      credential: {
        type: credential.type,
        headerName: saved.headerName,
        configured: saved.encryptedCredential !== null,
        status: saved.credentialStatus,
      },
    };
  }
  function assertRevision(
    id: string,
    revision: number,
    workspaceId: string | null = null,
  ) {
    const saved = selected(id, workspaceId);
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
    list(authority: ConnectionAuthority) {
      assertConnectionAuthority(authority, "read");
      return db
        .select()
        .from(connection)
        .where(connectionWorkspaceFilter(connectionWorkspaceId(authority)))
        .orderBy(connection.id)
        .all()
        .map(summary);
    },
    inspect(authority: ConnectionAuthority, id: string) {
      assertConnectionAuthority(authority, "read");
      const saved = selected(id, connectionWorkspaceId(authority));
      const tools = db
        .select()
        .from(connectionTool)
        .where(eq(connectionTool.connectionId, id))
        .orderBy(connectionTool.name)
        .all()
        .map(observedTool);
      return {
        ...summary(saved),
        tools,
      };
    },
    create(authority: ConnectionAuthority, input: unknown) {
      return work.run(async () => {
        assertConnectionAuthority(authority);
        const { saved, settings } = configured(
          input,
          undefined,
          connectionWorkspaceId(authority),
        );
        assertConnectionAuthority(authority);
        recordStaticCredential(authority, saved, settings);
        saveNamedConnection(saved, "insert");
        return summary(saved);
      });
    },
    importSlackSession(authority: OwnerAuthority, input: unknown) {
      return work.run(async () => {
        authority.assert();
        const parsed = slackSessionImportSchema.safeParse(input);
        if (
          !parsed.success ||
          (parsed.data.id === undefined) !==
            (parsed.data.revision === undefined)
        ) {
          throw inputInvalid();
        }
        const { name, id, revision, ...session } = parsed.data;
        const existing =
          id && revision ? assertRevision(id, revision) : undefined;
        if (existing) {
          restoreConnectionGate(db, existing.id, "test");
        }
        const principal = `slack:${session.teamId}/${session.userId}`;
        if (
          existing &&
          (existing.adapter !== "slack-browser" ||
            existing.sourceIdentity !== principal)
        ) {
          throw new OperationError(
            "SLACK_IDENTITY_MISMATCH",
            "Reconnect with the same Slack workspace and user. Create a separate Connection for a different account.",
          );
        }
        const fixture =
          slackDevelopment &&
          new URL(session.workspaceUrl).protocol === "http:";
        const { saved } = configured(
          {
            name,
            providerName: "Slack",
            adapter: "slack-browser",
            endpoint: session.workspaceUrl,
            network: fixture ? "internal" : "public",
            allowPlaintextCredentials: fixture,
            protocolVersion: "2025-03-26",
            credential: {
              type: "slack-session",
              secret: JSON.stringify(session),
            },
          },
          existing,
          null,
          true,
        );
        saved.sourceIdentity = principal;
        const assertCurrent = () => {
          authority.assert();
          if (existing) {
            assertRevision(existing.id, existing.revision);
          }
        };
        const discovery = beginDiscovery();
        try {
          const settings = settingsFrom(saved);
          const tools = await discoverSlackTools(
            settings,
            JSON.stringify(session),
            saved.targetRevision,
            discovery.controller.signal,
            assertCurrent,
            slackDevelopment,
          );
          return await coordinator.run(() => {
            assertCurrent();
            db.transaction(() => {
              saveNamedConnection(saved, existing ? "update" : "insert");
              installToolObservation(db, saved.id, tools);
              restoredConnectionVerified(db, saved.id, "test");
            });
            return summary(saved);
          });
        } finally {
          discovery.finish();
        }
      });
    },
    edit(authority: ConnectionAuthority, input: unknown) {
      return work.run(async () => {
        assertConnectionAuthority(authority);
        const workspaceId = connectionWorkspaceId(authority);
        const parsed = connectionEditSchema.safeParse(input);
        if (!parsed.success) {
          throw inputInvalid();
        }

        const { id, revision, ...settings } = parsed.data;
        const existing = assertRevision(id, revision, workspaceId);
        const repair = workspaceId
          ? restoreConnectionRepair(db, id)
          : undefined;
        if (workspaceId) {
          restoreConnectionGate(db, id, "setup");
        }
        if (
          repair &&
          repair.state !== "repaired" &&
          (existing.credentialType === "oauth") !==
            (settings.credential.type === "oauth")
        ) {
          throw new OperationError(
            "RESTORE_REVIEW_REQUIRED",
            "Finish reviewing and repairing this Connection before changing its authentication method.",
          );
        }
        const repairing = workspaceConnectionIsPaused(db, existing);
        if (
          repairing &&
          (existing.endpoint !== settings.endpoint ||
            existing.adapter !== settings.adapter ||
            existing.network !== settings.network ||
            existing.protocolVersion !== settings.protocolVersion ||
            existing.securityScheme !== settings.securityScheme ||
            JSON.stringify(existing.securitySelections) !==
              JSON.stringify(settings.securitySelections) ||
            existing.credentialType !== settings.credential.type ||
            existing.headerName !==
              (settings.credential.type === "header"
                ? settings.credential.headerName
                : null))
        ) {
          throw workspaceConnectionPaused();
        }
        const suppliedSecret =
          "secret" in settings.credential
            ? settings.credential.secret
            : undefined;
        if (
          "teamControl" in settings.credential &&
          settings.credential.teamControl &&
          !suppliedSecret
        ) {
          throw new OperationError(
            "CREDENTIAL_REQUIRED",
            "Supply a replacement credential when confirming independent team control.",
          );
        }
        if (
          existing.credentialScopes.length > 0 &&
          (existing.endpoint !== settings.endpoint ||
            existing.network !== settings.network ||
            existing.adapter !== settings.adapter ||
            existing.credentialType !== settings.credential.type ||
            existing.headerName !==
              (settings.credential.type === "header"
                ? settings.credential.headerName
                : null))
        ) {
          throw new OperationError(
            "INPUT_INVALID",
            "Remove additional credential scopes before changing the endpoint or credential profile.",
          );
        }
        // An explicit protocol-only edit rebinds the exact retained static secret in process.
        if (
          existing.protocolVersion !== settings.protocolVersion &&
          existing.endpoint === settings.endpoint &&
          existing.network === settings.network &&
          existing.adapter === settings.adapter &&
          existing.securityScheme === settings.securityScheme &&
          JSON.stringify(existing.securitySelections) ===
            JSON.stringify(settings.securitySelections) &&
          existing.credentialType === settings.credential.type &&
          existing.headerName ===
            (settings.credential.type === "header"
              ? settings.credential.headerName
              : null) &&
          (settings.credential.type === "bearer" ||
            settings.credential.type === "header") &&
          repair?.state !== "test-required" &&
          !settings.credential.secret &&
          existing.encryptedCredential
        ) {
          settings.credential.secret = await secrets.decrypt(
            existing,
            existing.encryptedCredential,
          );
        }
        const { saved, targetChanged } = configured(settings, existing);
        // A protocol-only rebind retains the original supplying authority.
        if (
          !suppliedSecret &&
          saved.credentialGeneration !== existing.credentialGeneration
        ) {
          const provenance = existing.workspaceCredentialProvenance;
          if (
            provenance &&
            existing.encryptedCredential &&
            saved.encryptedCredential
          ) {
            saved.workspaceCredentialProvenance = {
              ...provenance,
              generation: saved.credentialGeneration,
            };
          }
        }
        if (suppliedSecret) {
          recordStaticCredential(authority, saved, settings, existing);
        }
        if (existing.protocolVersion !== saved.protocolVersion) {
          saved.credentialScopes = await Promise.all(
            existing.credentialScopes.map(async (scope) => {
              const secret = await secrets.decrypt(
                scopeBinding(existing, scope),
                scope.encryptedCredential,
              );
              const replacement = {
                ...scope,
                credentialGeneration: scope.credentialGeneration + 1,
                credentialRevision: scope.credentialRevision + 1,
                ...(scope.provenance
                  ? {
                      provenance: {
                        ...scope.provenance,
                        generation: scope.credentialGeneration + 1,
                      },
                    }
                  : {}),
              };
              return {
                ...replacement,
                encryptedCredential: secrets.encrypt(
                  scopeBinding(saved, replacement),
                  secret,
                ),
              };
            }),
          );
        }
        const assertCurrent = () => {
          assertConnectionAuthority(authority);
          const current = assertRevision(id, revision, workspaceId);
          if (
            current.targetRevision !== existing.targetRevision ||
            current.credentialGeneration !== existing.credentialGeneration ||
            current.credentialRevision !== existing.credentialRevision ||
            current.credentialStatus !== existing.credentialStatus ||
            JSON.stringify(current.credentialScopes) !==
              JSON.stringify(existing.credentialScopes) ||
            current.oauthRefreshPending !== existing.oauthRefreshPending
          ) {
            throw new OperationError(
              "CONNECTION_CHANGED",
              "The Connection credential changed. Refresh its settings and try again.",
            );
          }
        };
        if (repairing && suppliedSecret) {
          const discovery = beginDiscovery();
          try {
            assertCurrent();
            if (saved.adapter === "openapi") {
              const pin = db
                .select({ snapshot: connectionCatalog.snapshot })
                .from(connectionCatalog)
                .where(eq(connectionCatalog.connectionId, id))
                .get()?.snapshot;
              const verify = openapiRepairVerifier(pin, settings);
              await prepareOpenapi(
                saved.openapiDocument ?? "",
                settings,
                saved.targetRevision,
                discovery.controller.signal,
              );
              const provider = await verify(
                suppliedSecret,
                discovery.controller.signal,
                assertCurrent,
              );
              const provenance = saved.workspaceCredentialProvenance;
              if (provenance) {
                saved.workspaceCredentialProvenance = {
                  ...provenance,
                  provider,
                };
              }
            } else {
              await discoverConnectionTools(
                settings,
                suppliedSecret,
                saved.targetRevision,
                discovery.controller.signal,
                assertCurrent,
                slackDevelopment,
              );
            }
          } finally {
            discovery.finish();
          }
        }

        return coordinator.run(() => {
          assertCurrent();
          db.transaction(() => {
            saveNamedConnection(saved, "update");
            if (targetChanged) {
              db.update(connectionTool)
                .set({
                  available: false,
                  fingerprint: null,
                  reason:
                    "Connection target or credential changed. Probe again.",
                })
                .where(eq(connectionTool.connectionId, id))
                .run();
            }
          });
          return summary(saved);
        });
      });
    },
    remove(authority: ConnectionAuthority, id: string, revision: number) {
      assertConnectionAuthority(authority);
      const workspaceId = connectionWorkspaceId(authority);
      db.transaction((tx) => {
        assertConnectionAuthority(authority);
        assertRevision(id, revision, workspaceId);
        if (workspaceId === null) {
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
        }
        tx.delete(connection).where(eq(connection.id, id)).run();
      });
      return {
        removed: true as const,
        connectionId: id,
      };
    },
    async importOpenapi(authority: OwnerAuthority, input: unknown) {
      return work.run(async () => {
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
        restoreConnectionGate(db, id, "setup");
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
      });
    },
    async probe(authority: ConnectionAuthority, id: string) {
      return work.run(async () => {
        assertConnectionAuthority(authority);
        const workspaceId = connectionWorkspaceId(authority);
        let saved = selected(id, workspaceId);
        assertWorkspaceConnectionNetwork(workspaceId, saved);
        restoreConnectionGate(db, id, "test");
        assertWorkspaceConnectionActive(db, saved);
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
                  assertConnectionAuthority(authority);
                  assertRevision(id, saved.revision, workspaceId);
                },
              )
            : null;
        saved = oauthSnapshot?.saved ?? saved;
        const secret = oauthSnapshot
          ? oauthSnapshot.secret
          : saved.encryptedCredential
            ? await secrets.decrypt(saved, saved.encryptedCredential)
            : null;
        const { controller, finish } = beginDiscovery();
        try {
          const assertCurrent = () => {
            assertConnectionAuthority(authority);
            const latest = assertRevision(id, saved.revision, workspaceId);
            restoreConnectionGate(db, id, "test");
            assertWorkspaceConnectionActive(db, latest);
            if (
              latest.credentialStatus !== "ready" ||
              latest.credentialRevision !== saved.credentialRevision ||
              latest.oauthRefreshPending
            ) {
              throw reauthRequired();
            }
            controller.signal.throwIfAborted();
          };
          const [error, tools] = await tryCatch(async () => {
            if (saved.adapter === "openapi") {
              const prepared = await prepareOpenapi(
                saved.openapiDocument ?? "",
                settings,
                saved.targetRevision,
                controller.signal,
                saved.credentialType === "oauth"
                  ? upstreamOAuth.profile(saved)
                  : undefined,
              );
              if (
                workspaceId &&
                saved.credentialType !== "oauth" &&
                restoreConnectionRepair(db, id)?.state === "test-required"
              ) {
                const pin = db
                  .select({ snapshot: connectionCatalog.snapshot })
                  .from(connectionCatalog)
                  .where(eq(connectionCatalog.connectionId, id))
                  .get()?.snapshot;
                const verify = openapiRepairVerifier(pin, settings);
                if (!secret) {
                  throw reauthRequired();
                }
                await verify(secret, controller.signal, assertCurrent);
              }
              return prepared;
            }
            if (saved.credentialScopes.length > 0) {
              return discoverCredentialScopes(
                saved,
                secrets,
                controller.signal,
                assertCurrent,
              );
            }
            return discoverConnectionTools(
              settings,
              secret,
              saved.targetRevision,
              controller.signal,
              assertCurrent,
              slackDevelopment,
            );
          });

          if (error) {
            await coordinator.run(() => {
              assertConnectionAuthority(authority);
              const latest = assertRevision(id, saved.revision, workspaceId);
              if (latest.credentialRevision !== saved.credentialRevision) {
                return;
              }
              db.transaction((tx) => {
                if (
                  isOperationError(error) &&
                  error.code === "CONNECTION_REAUTH_REQUIRED"
                ) {
                  const scopeId =
                    "credentialId" in error ? error.credentialId : null;
                  tx.update(connection)
                    .set(
                      typeof scopeId === "string"
                        ? {
                            credentialScopes: latest.credentialScopes.map(
                              (scope) =>
                                scope.id === scopeId
                                  ? {
                                      ...scope,
                                      credentialStatus:
                                        "reauth-required" as const,
                                    }
                                  : scope,
                            ),
                          }
                        : { credentialStatus: "reauth-required" },
                    )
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
            return db.transaction(() => {
              const observed = installToolObservation(db, id, tools);
              restoredConnectionVerified(db, id, "test");
              return observed;
            });
          });

          return {
            connectionId: id,
            tools: observed,
          };
        } finally {
          finish();
        }
      });
    },
  };
  return {
    ...operations,
    ...createConnectionScopeManagement(
      db,
      secrets,
      coordinator,
      work,
      summary,
      beginDiscovery,
    ),
    checkShortcutName(authority: OwnerAuthority, name: string, id?: string) {
      authority.assert();
      availableConnectionShortcutName(db, name, id, null);
    },
    updateState(authority: OwnerAuthority, id: string, revision: number) {
      authority.assert();
      return assertRevision(id, revision);
    },
    async prepareUpdate(
      authority: OwnerAuthority,
      existing: typeof connection.$inferSelect,
      input: unknown,
      document: string | null,
      executionChanged: boolean,
      bindingChanged: boolean,
      signal: AbortSignal,
      assertCurrent: () => void,
      stagedOAuth?: Awaited<ReturnType<typeof upstreamOAuth.stagedUpdate>>,
    ) {
      authority.assert();
      restoreConnectionGate(db, existing.id);
      const result = connectionSettingsSchema.safeParse(input);
      if (!result.success) {
        throw inputInvalid();
      }
      const parsed = result.data;
      if (
        bindingChanged &&
        parsed.credential.type !== "none" &&
        parsed.credential.type !== "oauth" &&
        !parsed.credential.secret
      ) {
        throw new OperationError(
          "CREDENTIAL_REQUIRED",
          "Supply a fresh credential for the reviewed target/account/resource binding. The working credential was not sent to the candidate.",
        );
      }
      const { saved, targetChanged } = configured(parsed, existing);
      saved.openapiDocument = document;
      saved.targetRevision =
        existing.targetRevision + (executionChanged || targetChanged ? 1 : 0);
      const oauth = saved.credentialType === "oauth";
      if (oauth && bindingChanged && !stagedOAuth) {
        throw new OperationError(
          "CONNECTION_REAUTH_REQUIRED",
          "Authorize the exact candidate with a fresh OAuth setup before applying it. The working grant remains applied.",
        );
      }
      let secret: string | null = null;
      if (stagedOAuth) {
        Object.assign(saved, stagedOAuth.credential);
        secret = stagedOAuth.secret;
      } else if (oauth) {
        const acquired = await upstreamOAuth.acquire(
          existing,
          signal,
          assertCurrent,
        );
        secret = acquired.secret;
      } else if (saved.encryptedCredential) {
        secret = await secrets.decrypt(saved, saved.encryptedCredential);
      }
      assertCurrent();
      let tools: Awaited<ReturnType<typeof prepareOpenapi>>;
      if (saved.adapter === "openapi") {
        tools = await prepareOpenapi(
          document ?? "",
          parsed,
          saved.targetRevision,
          signal,
          stagedOAuth?.profile ??
            (oauth ? upstreamOAuth.profile(existing) : undefined),
        );
      } else {
        tools = await discoverConnectionTools(
          parsed,
          secret,
          saved.targetRevision,
          signal,
          assertCurrent,
          slackDevelopment,
        );
      }
      assertCurrent();
      return {
        saved,
        tools,
        replaceCredential:
          saved.credentialGeneration !== existing.credentialGeneration,
      };
    },
    async openapiUpdateChanges(
      authority: OwnerAuthority,
      saved: typeof connection.$inferSelect,
      input: unknown,
      document: string,
      signal: AbortSignal,
    ) {
      authority.assert();
      const settings = connectionSettingsSchema.parse(input);
      const profile =
        saved.credentialType === "oauth"
          ? upstreamOAuth.profile(saved)
          : undefined;
      const oldTools = await prepareOpenapi(
        saved.openapiDocument ?? "",
        settingsFrom(saved),
        saved.targetRevision,
        signal,
        profile,
      );
      const newTools = await prepareOpenapi(
        document,
        settings,
        saved.targetRevision,
        signal,
        profile,
      );
      authority.assert();
      assertRevision(saved.id, saved.revision);
      const manifest = (tools: typeof oldTools) =>
        tools.map((tool) => [tool.name, tool.fingerprint, tool.available]);
      return (
        JSON.stringify(manifest(oldTools)) !==
        JSON.stringify(manifest(newTools))
      );
    },
    validateUpdate(saved: typeof connection.$inferSelect, signal: AbortSignal) {
      return assertTargetResolvable(settingsFrom(saved), signal);
    },
    publishUpdate(
      authority: OwnerAuthority,
      expected: typeof connection.$inferSelect,
      prepared: {
        saved: typeof connection.$inferSelect;
        replaceCredential: boolean;
      },
      snapshot: CatalogPin,
      executionChanged: boolean,
      assertCurrent: () => void,
      publishExtra: () => void,
    ) {
      return coordinator.run(() => {
        authority.assert();
        assertCurrent();
        const current = assertRevision(expected.id, expected.revision);
        if (current.credentialGeneration !== expected.credentialGeneration) {
          throw new OperationError(
            "CONNECTION_UPDATE_CONFLICT",
            "The credential binding changed. Refresh and prepare this update again.",
          );
        }
        // Routine rotation is independent of this record revision. Never replay a staged copy.
        const saved = prepared.replaceCredential
          ? prepared.saved
          : {
              ...prepared.saved,
              encryptedCredential: current.encryptedCredential,
              credentialRevision: current.credentialRevision,
              credentialGeneration: current.credentialGeneration,
              credentialStatus: current.credentialStatus,
              oauthBinding: current.oauthBinding,
              oauthRefreshPending: current.oauthRefreshPending,
            };
        if (saved.credentialType !== "oauth") {
          saved.oauthBinding = null;
          saved.oauthRefreshPending = false;
        }
        db.transaction(() => {
          saveNamedConnection(saved, "update");
          db.insert(connectionCatalog)
            .values({ connectionId: current.id, snapshot })
            .onConflictDoUpdate({
              target: connectionCatalog.connectionId,
              set: { snapshot },
            })
            .run();
          if (executionChanged) {
            db.update(connectionTool)
              .set({
                available: false,
                fingerprint: null,
                definition: null,
                observationRevision: sql`${connectionTool.observationRevision} + 1`,
                ownerClassification: "unknown",
                classificationFingerprint: null,
                classificationObservationRevision: null,
                classificationRevision: sql`${connectionTool.classificationRevision} + 1`,
                reason:
                  "Provider setup changed. Describe again and review Selected/Read-only approvals.",
              })
              .where(eq(connectionTool.connectionId, current.id))
              .run();
            db.delete(upstreamOAuthAttempt)
              .where(eq(upstreamOAuthAttempt.connectionId, current.id))
              .run();
          }
          if (saved.credentialType !== "oauth") {
            db.delete(upstreamOAuthSetup)
              .where(eq(upstreamOAuthSetup.connectionId, current.id))
              .run();
          }
          publishExtra();
        });
        return summary(saved);
      });
    },
    createPinned(
      authority: ConnectionAuthority,
      input: unknown,
      snapshot: CatalogPin,
      document: string | null,
      assertCurrent: () => void,
    ) {
      return work.run(async () => {
        return coordinator.run(() => {
          assertConnectionAuthority(authority);
          assertCurrent();
          const { saved, settings } = configured(
            input,
            undefined,
            connectionWorkspaceId(authority),
          );
          recordStaticCredential(authority, saved, settings);
          db.transaction(() => {
            saveNamedConnection(
              { ...saved, openapiDocument: document },
              "insert",
            );
            db.insert(connectionCatalog)
              .values({ connectionId: saved.id, snapshot })
              .run();
          });
          return summary({ ...saved, openapiDocument: document });
        });
      });
    },
    create(authority: ConnectionAuthority, input: unknown) {
      return work.run(async () => {
        return coordinator.run(() => operations.create(authority, input));
      });
    },
    remove(authority: ConnectionAuthority, id: string, revision: number) {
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
