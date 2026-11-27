import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  exchangeAuthorization,
  registerClient,
  startAuthorization,
  validateAuthorizationResponseIssuer,
} from "@modelcontextprotocol/client";
import {
  canAutomaticallyConfigureOAuth,
  catalogOAuthPublicSetup,
  publicOAuthSetup,
  slackAppRegistrationSchema,
  slackAppRegistrationWriteSchema,
  upstreamOAuthCancelSchema,
  upstreamOAuthCompleteSchema,
  upstreamOAuthConfigureSchema,
  upstreamOAuthConfirmSchema,
  upstreamOAuthGuidanceInputSchema,
  upstreamOAuthSetupSchema,
  upstreamOAuthStartSchema,
} from "@patchbay/contracts";
import { OperationError, tryCatch } from "@patchbay/utils";
import { and, eq, lt } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { z } from "zod";
import type { BackupFence } from "./backup-fence.js";
import { assertCatalogOAuthSetup } from "./catalog-oauth.js";
import {
  assertConnectionAuthority,
  type ConnectionAuthority,
  connectionWorkspaceFilter,
  connectionWorkspaceId,
  type WorkspaceConnectionAuthority,
} from "./connection-authority.js";
import type { createConsumerCoordinator } from "./consumer-coordinator.js";
import {
  upstreamOAuthCallback as callback,
  compileOAuthGuidance,
} from "./oauth-guidance.js";
import type { OwnerAuthority } from "./owner.js";
import {
  restoreConnectionGate,
  restoredConnectionVerified,
} from "./restore-repairs.js";
import {
  connection,
  connectionCatalog,
  connectionTool,
  connectionUpdate,
  upstreamOAuthApp,
  upstreamOAuthAttempt,
  upstreamOAuthSetup,
} from "./schema.js";
import {
  workspaceConnectionIsPaused,
  workspaceCredentialProvenance,
} from "./shared-connection-credentials.js";
import { createUpstreamOAuthCredentials } from "./upstream-oauth-credentials.js";
import {
  assertUpstreamOAuthOrigin,
  checkedGrant,
  clientSchema,
  exactClientAuthentication,
  grantSchema,
  mcpOAuthResource,
  metadataSchema,
  oauthFetch,
  oauthInput,
  preparedSetupSchema,
  validateOAuthEndpoints,
} from "./upstream-oauth-profile.js";
import {
  type OAuthSecretBinding,
  upstreamOAuthSecretStore,
} from "./upstream-oauth-secret.js";

import { oauthTokenFetch } from "./upstream-oauth-token.js";
import {
  assertWorkspaceConnectionNetwork,
  assertWorkspaceOAuthNetwork,
} from "./workspace-connection-network.js";

export type UpstreamOwnerAuthority = OwnerAuthority & {
  browser: {
    ownerId: string;
    generation: number;
    sessionId: string;
    epoch: string;
  };
};
type UpstreamConnectionAuthority =
  | UpstreamOwnerAuthority
  | WorkspaceConnectionAuthority;

function browserBinding(authority: UpstreamConnectionAuthority) {
  if ("workspaceId" in authority) {
    // The attempt's Workspace ID distinguishes this User binding from legacy Owner proofs.
    return {
      ownerId: authority.userId,
      generation: 0,
      sessionId: authority.sessionId,
      epoch: authority.epoch,
    };
  }
  return authority.browser;
}

const attemptPayloadSchema = z.object({
  prepared: preparedSetupSchema,
  codeVerifier: z.string(),
});
export function createUpstreamOAuthService(
  db: BetterSQLite3Database,
  key: Buffer,
  installationId: string,
  coordinator: ReturnType<typeof createConsumerCoordinator>,
  development = false,
  work: BackupFence,
) {
  const shutdown = new AbortController();
  const budget = () => {
    return AbortSignal.any([shutdown.signal, AbortSignal.timeout(10_000)]);
  };
  const secrets = upstreamOAuthSecretStore(key, installationId);
  const credentials = createUpstreamOAuthCredentials(
    db,
    key,
    installationId,
    coordinator,
    development,
    shutdown.signal,
    work,
  );
  function selected(
    authority: ConnectionAuthority,
    id: string,
    revision?: number,
  ) {
    const saved = db
      .select()
      .from(connection)
      .where(
        and(
          eq(connection.id, id),
          connectionWorkspaceFilter(connectionWorkspaceId(authority)),
        ),
      )
      .get();
    if (
      saved?.credentialType !== "oauth" ||
      (revision !== undefined && saved.revision !== revision)
    ) {
      throw new OperationError(
        "CONNECTION_CHANGED",
        "Refresh this OAuth Connection and try again.",
      );
    }
    return saved;
  }
  function binding(
    saved: Pick<
      typeof upstreamOAuthSetup.$inferSelect,
      "connectionId" | "issuer" | "appId" | "resource" | "generation"
    >,
  ): OAuthSecretBinding {
    return { ...saved, generation: saved.generation };
  }
  function attemptBinding(
    saved: typeof upstreamOAuthAttempt.$inferSelect,
  ): OAuthSecretBinding {
    return { ...saved, generation: saved.setupGeneration };
  }
  function setupRow(id: string) {
    const row = db
      .select()
      .from(upstreamOAuthSetup)
      .where(eq(upstreamOAuthSetup.connectionId, id))
      .get();
    if (!row) {
      throw new OperationError(
        "UPSTREAM_OAUTH_SETUP_REQUIRED",
        "Configure the OAuth app and its exact approved endpoints before authorizing this Connection.",
      );
    }
    return row;
  }
  function configured(id: string) {
    const row = setupRow(id);
    const prepared = preparedSetupSchema.parse(
      secrets.decrypt("setup", binding(row), row.encrypted),
    );
    if (
      prepared.setup.issuer !== row.issuer ||
      prepared.setup.appId !== row.appId ||
      (prepared.resource ?? "") !== row.resource ||
      prepared.client.issuer !== row.issuer
    ) {
      throw oauthInput();
    }
    return { row, prepared };
  }
  function attemptConnection(
    authority: UpstreamConnectionAuthority,
    saved: typeof upstreamOAuthAttempt.$inferSelect,
  ) {
    if (saved.catalogUpdateId) {
      const update = db
        .select()
        .from(connectionUpdate)
        .where(eq(connectionUpdate.id, saved.catalogUpdateId))
        .get();
      const current = db
        .select()
        .from(connection)
        .where(
          and(
            eq(connection.id, saved.connectionId),
            connectionWorkspaceFilter(null),
          ),
        )
        .get();
      if (
        !update ||
        update.expiresAt <= Date.now() ||
        update.connectionRevision !== saved.connectionRevision ||
        current?.revision !== saved.connectionRevision
      ) {
        throw callbackFailed();
      }
      return current;
    }
    return selected(authority, saved.connectionId, saved.connectionRevision);
  }
  function currentAttempt(
    authority: UpstreamConnectionAuthority,
    id: string,
    flowBindings: ReadonlyMap<string, readonly string[]>,
    status: string,
  ) {
    assertConnectionAuthority(authority);
    const saved = db
      .select()
      .from(upstreamOAuthAttempt)
      .where(eq(upstreamOAuthAttempt.id, id))
      .get();
    const browser = browserBinding(authority);
    const proofs = flowBindings.get(id) ?? [];
    if (
      !saved ||
      saved.workspaceId !== connectionWorkspaceId(authority) ||
      saved.status !== status ||
      saved.expiresAt <= Date.now() ||
      saved.ownerId !== browser.ownerId ||
      saved.ownerGeneration !== browser.generation ||
      saved.sessionId !== browser.sessionId ||
      saved.authorityEpoch !== browser.epoch ||
      proofs.length !== 1 ||
      digest(proofs[0] ?? "") !== saved.flowDigest ||
      (!saved.catalogUpdateId &&
        setupRow(saved.connectionId).generation !== saved.setupGeneration)
    ) {
      throw callbackFailed();
    }
    const current = attemptConnection(authority, saved);
    if (
      saved.workspaceId &&
      current.credentialGeneration !== saved.credentialGeneration
    ) {
      throw callbackFailed();
    }
    assertWorkspaceConnectionNetwork(current.workspaceId, current);
    return saved;
  }
  function preview(
    saved: typeof upstreamOAuthAttempt.$inferSelect,
    grant: z.infer<typeof grantSchema>,
  ) {
    const scopes = grant.scopeEvidence;
    return {
      ...(saved.catalogUpdateId
        ? { catalogUpdateId: saved.catalogUpdateId }
        : {}),
      attemptId: saved.id,
      connectionId: saved.connectionId,
      accountVerified: false as const,
      account: "Unverified account" as const,
      resource: grant.prepared.resource ?? null,
      scopes,
      binding: {
        ...publicOAuthSetup(grant.prepared.setup),
        clientId: grant.prepared.client.client_id,
      },
      requiredScopesMissing:
        scopes !== null &&
        grant.prepared.setup.scopes.some((scope) => {
          return !scopes.includes(scope);
        }),
      expiresAt: grant.expiresAt,
      refreshTokenAvailable: !!grant.tokens.refresh_token,
    };
  }
  function installationSlackSetup(saved: typeof connection.$inferSelect) {
    const pin = db
      .select()
      .from(connectionCatalog)
      .where(eq(connectionCatalog.connectionId, saved.id))
      .get()?.snapshot;
    if (
      pin?.origin !== "bundled" ||
      pin.providerId !== "slack" ||
      pin.setupId !== "web-api" ||
      saved.adapter !== "openapi" ||
      saved.endpoint !== "https://slack.com/api"
    ) {
      return null;
    }
    const alternative = pin.definition.setups.find(
      (entry) => entry.id === pin.setupId,
    );
    const setup = alternative ? catalogOAuthPublicSetup(alternative) : null;
    return setup?.tokenResponseProfile === "slack-user-rfc" &&
      setup.clientAuthMethod === "none"
      ? setup
      : null;
  }
  function appRegistration(authority: OwnerAuthority) {
    authority.assert();
    const row = db
      .select()
      .from(upstreamOAuthApp)
      .where(eq(upstreamOAuthApp.appId, "slack-web-api"))
      .get();
    return row
      ? slackAppRegistrationSchema.parse({
          clientId: row.clientId,
          revision: row.revision,
        })
      : null;
  }
  function assertAppRevision(
    authority: OwnerAuthority,
    revision: number | undefined,
  ) {
    if (appRegistration(authority)?.revision !== revision) {
      throw new OperationError(
        "CONNECTION_CHANGED",
        "The installation Slack app changed. Refresh before authorizing this Connection.",
      );
    }
  }
  function status(authority: ConnectionAuthority, id: string, origin: string) {
    assertConnectionAuthority(authority);
    const saved = selected(authority, id);
    const installationAppSupported =
      !saved.workspaceId && !!installationSlackSetup(saved);
    const registration =
      installationAppSupported && "assert" in authority
        ? appRegistration(authority)
        : null;
    const row = db
      .select()
      .from(upstreamOAuthSetup)
      .where(eq(upstreamOAuthSetup.connectionId, id))
      .get();
    if (!row) {
      const pin = db
        .select()
        .from(connectionCatalog)
        .where(eq(connectionCatalog.connectionId, id))
        .get()?.snapshot;
      const alternative = pin?.definition.setups.find(
        (entry) => entry.id === pin.setupId,
      );
      return {
        installationAppSupported,
        appRegistration: registration,
        suggestedSetup: alternative
          ? catalogOAuthPublicSetup(alternative)
          : null,
        connectionId: id,
        revision: saved.revision,
        configured: false as const,
        authorizationPage: authorizationPage(origin, id, saved.workspaceId),
      };
    }
    const { prepared } = configured(id);
    const { clientSecret: _secret, ...setup } = prepared.setup;
    return {
      connectionId: id,
      revision: saved.revision,
      installationAppSupported,
      appRegistration: registration,
      configured: true as const,
      authorizationPage: authorizationPage(origin, id, saved.workspaceId),
      setup,
      clientId: prepared.client.client_id,
      callback: callback(origin, row.issuer, row.appId, saved.workspaceId),
      status: saved.credentialStatus,
      accountVerified: false as const,
      account: "Unverified account",
      coupling:
        "The provider may share app/account grants. Local disconnect does not revoke provider access.",
      requiredScopes: setup.scopes,
      grant: credentials.profile(saved),
    };
  }
  async function prepareConfiguration(
    saved: typeof connection.$inferSelect,
    setup: typeof upstreamOAuthSetupSchema._output,
    origin: string,
    dev: boolean,
    assertCurrent: () => void,
    catalogUpdate = false,
  ) {
    assertUpstreamOAuthOrigin(origin);
    assertWorkspaceConnectionNetwork(saved.workspaceId, saved);
    assertWorkspaceOAuthNetwork(saved.workspaceId, setup);
    restoreConnectionGate(db, saved.id, "consent");
    const id = saved.id;
    const catalogPin = db
      .select()
      .from(connectionCatalog)
      .where(eq(connectionCatalog.connectionId, id))
      .get()?.snapshot;
    const catalogAlternative = catalogPin?.definition.setups.find(
      (alternative) => alternative.id === catalogPin.setupId,
    );
    if (catalogAlternative && !catalogUpdate) {
      if (catalogAlternative.authentication.type !== "oauth-code") {
        throw oauthInput();
      }
      assertCatalogOAuthSetup(catalogAlternative.authentication.setup, setup);
      setup.guidance = {
        ...catalogAlternative.guidance,
        alternativeId: catalogAlternative.id,
      };
    }

    const signal = budget();
    await validateOAuthEndpoints(setup, dev, signal);
    let metadata: z.infer<typeof metadataSchema>;
    if (setup.metadataEndpoint) {
      const response = await oauthFetch(
        setup.metadataEndpoint,
        dev,
        "metadata",
        signal,
        assertCurrent,
      )(setup.metadataEndpoint.url, { method: "GET" });
      if (!response.ok) {
        throw oauthInput();
      }
      const value: unknown = await response.json();
      metadata = metadataSchema.parse(value);
    } else if (saved.adapter === "openapi" && setup.pkceS256) {
      metadata = {
        issuer: setup.issuer,
        authorization_endpoint: setup.authorizationEndpoint.url,
        token_endpoint: setup.tokenEndpoint.url,
        response_types_supported: ["code"],
        code_challenge_methods_supported: ["S256"],
        token_endpoint_auth_methods_supported: [setup.clientAuthMethod],
        authorization_response_iss_parameter_supported:
          setup.issuerResponseParameterSupported,
      };
    } else {
      throw oauthInput();
    }
    if (
      metadata.issuer !== setup.issuer ||
      metadata.authorization_endpoint !== setup.authorizationEndpoint.url ||
      metadata.token_endpoint !== setup.tokenEndpoint.url ||
      !metadata.response_types_supported.includes("code") ||
      !metadata.code_challenge_methods_supported.includes("S256") ||
      !metadata.token_endpoint_auth_methods_supported.includes(
        setup.clientAuthMethod,
      )
    ) {
      throw oauthInput();
    }
    const resource =
      saved.adapter === "remote-mcp"
        ? mcpOAuthResource(saved.endpoint, setup.resource)
        : setup.resource;
    if (saved.adapter === "remote-mcp") {
      if (!setup.resourceMetadataEndpoint) {
        throw oauthInput();
      }
      const response = await oauthFetch(
        setup.resourceMetadataEndpoint,
        dev,
        "metadata",
        budget(),
        assertCurrent,
      )(setup.resourceMetadataEndpoint.url, { method: "GET" });
      if (!response.ok) {
        throw oauthInput();
      }
      const value: unknown = await response.json();
      const protectedResource = z
        .object({
          resource: z.string(),
          authorization_servers: z.array(z.string()),
        })
        .parse(value);
      if (
        protectedResource.resource !== resource ||
        !protectedResource.authorization_servers.includes(setup.issuer)
      ) {
        throw oauthInput();
      }
    }
    const redirect = callback(
      origin,
      setup.issuer,
      setup.appId,
      saved.workspaceId,
    );
    let client: z.infer<typeof clientSchema>;
    if (setup.registration === "dynamic") {
      if (
        saved.adapter !== "remote-mcp" ||
        !setup.registrationEndpoint ||
        metadata.registration_endpoint !== setup.registrationEndpoint.url ||
        setup.clientSecret ||
        setup.clientId
      ) {
        throw oauthInput();
      }
      const result = await registerClient(setup.issuer, {
        metadata,
        clientMetadata: {
          client_name: "Patchbay upstream Connection",
          redirect_uris: [redirect],
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          token_endpoint_auth_method: setup.clientAuthMethod,
        },
        scope: setup.scopes.join(" "),
        fetchFn: oauthFetch(
          setup.registrationEndpoint,
          dev,
          "oauth",
          budget(),
          assertCurrent,
        ),
      });
      if (result.token_endpoint_auth_method !== setup.clientAuthMethod) {
        throw oauthInput();
      }
      client = clientSchema.parse({ ...result, issuer: setup.issuer });
    } else {
      if (
        !setup.clientId ||
        (setup.clientAuthMethod !== "none" && !setup.clientSecret) ||
        (setup.clientAuthMethod === "none" && setup.clientSecret)
      ) {
        throw oauthInput();
      }
      client = {
        client_id: setup.clientId,
        issuer: setup.issuer,
        ...(setup.clientSecret ? { client_secret: setup.clientSecret } : {}),
      };
    }
    const prepared = {
      setup,
      metadata,
      client,
      callback: redirect,
      origin,
      resource,
    };
    return prepared;
  }
  async function saveConfiguration(
    authority: ConnectionAuthority,
    id: string,
    revision: number,
    setup: typeof upstreamOAuthSetupSchema._output,
    origin: string,
    dev: boolean,
    appRegistrationRevision?: number,
  ) {
    const saved = selected(authority, id, revision);
    const assertCurrent = () => {
      assertConnectionAuthority(authority);
      selected(authority, id, revision);
      if (appRegistrationRevision !== undefined && "assert" in authority) {
        assertAppRevision(authority, appRegistrationRevision);
      }
    };
    const prepared = await prepareConfiguration(
      saved,
      setup,
      origin,
      dev,
      assertCurrent,
    );
    return coordinator.run(() => {
      assertCurrent();
      const old = db
        .select()
        .from(upstreamOAuthSetup)
        .where(eq(upstreamOAuthSetup.connectionId, id))
        .get();
      const row = {
        connectionId: id,
        generation: (old?.generation ?? 0) + 1,
        issuer: setup.issuer,
        appId: setup.appId,
        resource: prepared.resource ?? "",
      };
      const encrypted = secrets.encrypt("setup", binding(row), prepared);
      db.transaction(() => {
        if (
          !saved.workspaceId &&
          installationSlackSetup(saved) &&
          setup.clientId
        ) {
          // First app setup becomes the installation default. A Connection override
          // never silently replaces an already saved default.
          db.insert(upstreamOAuthApp)
            .values({
              appId: "slack-web-api",
              clientId: setup.clientId,
              revision: 1,
            })
            .onConflictDoNothing()
            .run();
        }
        db.insert(upstreamOAuthSetup)
          .values({ ...row, encrypted })
          .onConflictDoUpdate({
            target: upstreamOAuthSetup.connectionId,
            set: { ...row, encrypted },
          })
          .run();
        db.delete(upstreamOAuthAttempt)
          .where(eq(upstreamOAuthAttempt.connectionId, id))
          .run();
        db.update(connection)
          .set({ revision: revision + 1 })
          .where(eq(connection.id, id))
          .run();
      });
      return status(authority, id, origin);
    });
  }
  async function startPrepared(
    authority: UpstreamConnectionAuthority,
    id: string,
    revision: number,
    row: Pick<
      typeof upstreamOAuthSetup.$inferSelect,
      "issuer" | "appId" | "resource" | "generation" | "connectionId"
    >,
    prepared: typeof preparedSetupSchema._output,
    dev: boolean,
    assertCurrent: () => void,
    catalogUpdateId?: string,
  ) {
    assertWorkspaceOAuthNetwork(
      connectionWorkspaceId(authority),
      prepared.setup,
    );
    await validateOAuthEndpoints(prepared.setup, dev, budget());
    const state = randomBytes(32).toString("base64url");
    const flow = randomBytes(32).toString("base64url");
    const authorization = await startAuthorization(row.issuer, {
      metadata: prepared.metadata,
      clientInformation: prepared.client,
      redirectUrl: prepared.callback,
      scope: prepared.setup.scopes.join(" "),
      state,
      ...(prepared.resource ? { resource: prepared.resource } : {}),
    });
    for (const [name, value] of Object.entries(
      prepared.setup.authorizationParameters,
    )) {
      authorization.authorizationUrl.searchParams.set(name, value);
    }
    const attemptId = randomUUID();
    const expiresAt = Date.now() + 600_000;
    return coordinator.run(() => {
      assertConnectionAuthority(authority);
      assertCurrent();
      if (!catalogUpdateId && setupRow(id).generation !== row.generation) {
        throw callbackFailed();
      }
      const browser = browserBinding(authority);
      const credentialGeneration =
        "workspaceId" in authority
          ? selected(authority, id, revision).credentialGeneration
          : null;
      db.transaction(() => {
        db.delete(upstreamOAuthAttempt)
          .where(lt(upstreamOAuthAttempt.expiresAt, Date.now()))
          .run();
        db.delete(upstreamOAuthAttempt)
          .where(eq(upstreamOAuthAttempt.connectionId, id))
          .run();
        if (db.select().from(upstreamOAuthAttempt).all().length >= 32) {
          throw new OperationError(
            "UPSTREAM_OAUTH_BUSY",
            "There are too many pending upstream authorizations. Finish or cancel an existing attempt.",
          );
        }
        db.insert(upstreamOAuthAttempt)
          .values({
            id: attemptId,
            catalogUpdateId: catalogUpdateId ?? null,
            connectionId: id,
            connectionRevision: revision,
            credentialGeneration,
            setupGeneration: row.generation,
            issuer: row.issuer,
            appId: row.appId,
            resource: row.resource,
            workspaceId: connectionWorkspaceId(authority),
            ownerId: browser.ownerId,
            ownerGeneration: browser.generation,
            sessionId: browser.sessionId,
            authorityEpoch: browser.epoch,
            stateDigest: digest(state),
            flowDigest: digest(flow),
            bindingId:
              new URL(prepared.callback).pathname.split("/").at(-1) ?? "",
            expiresAt,
            status: "pending",
            encrypted: secrets.encrypt(`attempt:${attemptId}`, binding(row), {
              prepared,
              codeVerifier: authorization.codeVerifier,
            }),
          })
          .run();
      });
      return {
        receipt: {
          attemptId,
          authorizationUrl: authorization.authorizationUrl.href,
          expiresAt,
        },
        flowProof: flow,
      };
    });
  }
  return {
    async stageUpdate(
      authority: UpstreamOwnerAuthority,
      origin: string,
      dev: boolean,
      saved: typeof connection.$inferSelect,
      setup: typeof upstreamOAuthSetupSchema._output,
      updateId: string,
      assertCurrent: () => void,
    ) {
      return work.run(async () => {
        const prepared = await prepareConfiguration(
          saved,
          setup,
          origin,
          dev,
          assertCurrent,
          true,
        );
        assertCurrent();
        const row = {
          connectionId: saved.id,
          generation: 0,
          issuer: setup.issuer,
          appId: setup.appId,
          resource: prepared.resource ?? "",
        };
        const started = await startPrepared(
          authority,
          saved.id,
          saved.revision,
          row,
          prepared,
          dev,
          assertCurrent,
          updateId,
        );
        return {
          ...started,
          publicSetup: {
            ...publicOAuthSetup(prepared.setup),
            clientId: prepared.client.client_id,
          },
        };
      });
    },
    async stagedUpdate(
      authority: UpstreamOwnerAuthority,
      flowBindings: ReadonlyMap<string, readonly string[]>,
      updateId: string,
      attemptId: string,
      candidate: typeof connection.$inferSelect,
    ) {
      return work.run(async () => {
        const row = currentAttempt(
          authority,
          attemptId,
          flowBindings,
          "staged",
        );
        if (
          row.catalogUpdateId !== updateId ||
          row.connectionId !== candidate.id
        ) {
          throw callbackFailed();
        }
        const grant = grantSchema.parse(
          secrets.decrypt(
            `staged:${row.id}`,
            attemptBinding(row),
            row.encrypted,
          ),
        );
        if (preview(row, grant).requiredScopesMissing) {
          throw new OperationError(
            "UPSTREAM_OAUTH_SCOPES_MISSING",
            "Required scopes are missing. Cancel and authorize again; the old grant remains applied.",
          );
        }
        await validateOAuthEndpoints(
          grant.prepared.setup,
          development,
          budget(),
        );
        currentAttempt(authority, attemptId, flowBindings, "staged");
        const generation = candidate.credentialGeneration + 1;
        const credential = {
          encryptedCredential: secrets.encrypt(
            "grant",
            {
              connectionId: candidate.id,
              issuer: row.issuer,
              appId: row.appId,
              resource: row.resource,
              generation,
            },
            grant,
          ),
          credentialStatus: "ready",
          oauthBinding: {
            issuer: row.issuer,
            appId: row.appId,
            resource: row.resource,
          },
          oauthRefreshPending: false,
          credentialGeneration: generation,
          credentialRevision: candidate.credentialRevision + 1,
        };
        const previous = db
          .select()
          .from(upstreamOAuthSetup)
          .where(eq(upstreamOAuthSetup.connectionId, candidate.id))
          .get();
        const setup = {
          connectionId: candidate.id,
          generation: (previous?.generation ?? 0) + 1,
          issuer: row.issuer,
          appId: row.appId,
          resource: row.resource,
        };
        const encryptedSetup = secrets.encrypt(
          "setup",
          binding(setup),
          grant.prepared,
        );
        return {
          credential,
          secret: grant.tokens.access_token,
          profile: {
            issuer: row.issuer,
            authorizationEndpoint:
              grant.prepared.setup.authorizationEndpoint.url,
            tokenEndpoint: grant.prepared.setup.tokenEndpoint.url,
            scopes: grant.scopeEvidence ?? grant.prepared.setup.scopes,
          },
          assertCurrent: () => {
            currentAttempt(authority, attemptId, flowBindings, "staged");
          },
          publish: () => {
            db.insert(upstreamOAuthSetup)
              .values({
                ...setup,
                encrypted: encryptedSetup,
              })
              .onConflictDoUpdate({
                target: upstreamOAuthSetup.connectionId,
                set: {
                  ...setup,
                  encrypted: encryptedSetup,
                },
              })
              .run();
          },
        };
      });
    },
    stop() {
      shutdown.abort();
    },
    status,
    appRegistration,
    async saveAppRegistration(authority: OwnerAuthority, input: unknown) {
      return work.run(async () => {
        authority.assert();
        const parsed = slackAppRegistrationWriteSchema.safeParse(input);
        if (!parsed.success) {
          throw new OperationError(
            "INPUT_INVALID",
            "Enter a valid Slack client ID and the reviewed app revision.",
          );
        }
        return coordinator.run(() => {
          authority.assert();
          const current = appRegistration(authority);
          if ((current?.revision ?? 0) !== parsed.data.revision) {
            throw new OperationError(
              "CONNECTION_CHANGED",
              "The Slack app changed. Refresh before saving again.",
            );
          }
          db.insert(upstreamOAuthApp)
            .values({
              appId: "slack-web-api",
              clientId: parsed.data.clientId,
              revision: parsed.data.revision + 1,
            })
            .onConflictDoUpdate({
              target: upstreamOAuthApp.appId,
              set: {
                clientId: parsed.data.clientId,
                revision: parsed.data.revision + 1,
              },
            })
            .run();
          return slackAppRegistrationSchema.parse({
            clientId: parsed.data.clientId,
            revision: parsed.data.revision + 1,
          });
        });
      });
    },
    guidance(authority: ConnectionAuthority, id: string, origin: string) {
      assertConnectionAuthority(authority);
      const saved = selected(authority, id);
      const active = credentials.publicSetup(saved);
      const row = db
        .select()
        .from(upstreamOAuthSetup)
        .where(eq(upstreamOAuthSetup.connectionId, id))
        .get();
      const pending = db
        .select()
        .from(upstreamOAuthAttempt)
        .where(eq(upstreamOAuthAttempt.connectionId, id))
        .get();
      const prepared = row ? configured(id).prepared : null;
      const pin = db
        .select()
        .from(connectionCatalog)
        .where(eq(connectionCatalog.connectionId, id))
        .get()?.snapshot;
      const catalogSetup = pin?.definition.setups.find(
        (setup) => setup.id === pin.setupId,
      );
      const catalogPublicSetup = catalogSetup
        ? catalogOAuthPublicSetup(catalogSetup)
        : null;
      const appliedGuidance = catalogSetup
        ? { ...catalogSetup.guidance, alternativeId: catalogSetup.id }
        : undefined;
      const provenance = pin
        ? {
            origin: pin.origin,
            providerId: pin.providerId,
            revision: pin.revision,
            digest: pin.digest,
          }
        : undefined;

      return {
        state: prepared
          ? ("configured" as const)
          : ("missing-app-details" as const),
        applied: active
          ? compileOAuthGuidance({
              ...(provenance ? { provenance } : {}),
              ...active,
              setup: {
                ...active.setup,
                ...(appliedGuidance ? { guidance: appliedGuidance } : {}),
              },
              provider: saved.providerName,
              connectionId: id,
              workspaceId: saved.workspaceId,
              origin,
              mode: "applied",
              state:
                active.origin !== origin
                  ? "origin-repair"
                  : saved.credentialStatus === "ready"
                    ? "connected"
                    : "reconnect-required",
            })
          : null,
        saved: prepared
          ? compileOAuthGuidance({
              ...(provenance ? { provenance } : {}),
              setup: {
                ...publicOAuthSetup(prepared.setup),
                ...(appliedGuidance ? { guidance: appliedGuidance } : {}),
                resource: prepared.resource,
                clientId: prepared.client.client_id,
              },
              registeredCallback: prepared.callback,
              provider: saved.providerName,
              connectionId: id,
              workspaceId: saved.workspaceId,
              origin,
              mode: "saved-setup",
              state:
                prepared.origin !== origin
                  ? "origin-repair"
                  : pending &&
                      pending.expiresAt > Date.now() &&
                      ["pending", "staged"].includes(pending.status)
                    ? "authorization-pending"
                    : "authorization-needed",
            })
          : catalogPublicSetup
            ? compileOAuthGuidance({
                setup: catalogPublicSetup,
                provider: saved.providerName,
                connectionId: id,
                workspaceId: saved.workspaceId,
                origin,
                mode: "draft-preview",
                state: "registration-needed",
                ...(provenance ? { provenance } : {}),
              })
            : null,
      };
    },
    async previewGuidance(
      authority: ConnectionAuthority,
      origin: string,
      dev: boolean,
      input: unknown,
    ) {
      return work.run(async () => {
        assertConnectionAuthority(authority);
        assertUpstreamOAuthOrigin(origin);
        const parsed = upstreamOAuthGuidanceInputSchema.safeParse(input);
        if (!parsed.success) {
          throw oauthInput();
        }
        const { id, revision, setup } = parsed.data;
        const saved = selected(authority, id, revision);
        restoreConnectionGate(db, id, "consent");
        const complete = upstreamOAuthSetupSchema.parse(setup);
        assertWorkspaceConnectionNetwork(saved.workspaceId, saved);
        assertWorkspaceOAuthNetwork(saved.workspaceId, complete);
        await validateOAuthEndpoints(complete, dev, budget());
        assertConnectionAuthority(authority);
        selected(authority, id, revision);
        if (
          (saved.adapter === "remote-mcp" && !setup.resourceMetadataEndpoint) ||
          (setup.registration === "dynamic" &&
            (saved.adapter !== "remote-mcp" ||
              !setup.metadataEndpoint ||
              !setup.registrationEndpoint ||
              setup.clientId))
        ) {
          throw oauthInput();
        }
        return compileOAuthGuidance({
          setup: {
            ...setup,
            resource:
              saved.adapter === "remote-mcp"
                ? mcpOAuthResource(saved.endpoint, setup.resource)
                : setup.resource,
          },
          provider: saved.providerName,
          connectionId: id,
          workspaceId: saved.workspaceId,
          origin,
          mode: "draft-preview",
          state:
            setup.registration === "dynamic"
              ? "registration-available"
              : setup.clientId
                ? "authorization-needed"
                : "registration-needed",
        });
      });
    },
    async configure(
      authority: ConnectionAuthority,
      origin: string,
      dev: boolean,
      input: unknown,
    ) {
      return work.run(async () => {
        assertConnectionAuthority(authority);
        assertUpstreamOAuthOrigin(origin);
        const parsed = upstreamOAuthConfigureSchema.safeParse(input);
        if (!parsed.success) {
          throw oauthInput();
        }
        const { id, revision, setup } = parsed.data;
        return saveConfiguration(authority, id, revision, setup, origin, dev);
      });
    },
    async start(
      authority: UpstreamConnectionAuthority,
      origin: string,
      dev: boolean,
      input: unknown,
    ) {
      return work.run(async () => {
        assertConnectionAuthority(authority);
        assertUpstreamOAuthOrigin(origin);
        const parsed = upstreamOAuthStartSchema.safeParse(input);
        if (!parsed.success) {
          throw oauthInput();
        }
        const { id } = parsed.data;
        let revision = parsed.data.revision;
        let selectedConnection = selected(authority, id, revision);
        assertWorkspaceConnectionNetwork(
          selectedConnection.workspaceId,
          selectedConnection,
        );
        restoreConnectionGate(db, id, "consent");
        const pin = db
          .select()
          .from(connectionCatalog)
          .where(eq(connectionCatalog.connectionId, id))
          .get()?.snapshot;
        const alternative = pin?.definition.setups.find(
          (entry) => entry.id === pin.setupId,
        );
        const existing = db
          .select()
          .from(upstreamOAuthSetup)
          .where(eq(upstreamOAuthSetup.connectionId, id))
          .get();
        if (!existing && alternative) {
          const suggested = catalogOAuthPublicSetup(alternative);
          const registration =
            "assert" in authority && installationSlackSetup(selectedConnection)
              ? appRegistration(authority)
              : null;
          if (registration && "assert" in authority) {
            assertAppRevision(authority, parsed.data.appRegistrationRevision);
          }
          if (
            registration ||
            canAutomaticallyConfigureOAuth(
              selectedConnection.adapter,
              suggested,
            )
          ) {
            const setup = upstreamOAuthSetupSchema.parse({
              ...suggested,
              ...(registration ? { clientId: registration.clientId } : {}),
            });
            // Exact destinations on the MCP origin share its Owner-selected
            // network permission. Other OAuth origins remain public-only.
            for (const endpoint of [
              setup.metadataEndpoint,
              setup.resourceMetadataEndpoint,
              setup.authorizationEndpoint,
              setup.tokenEndpoint,
              setup.registrationEndpoint,
            ]) {
              if (
                endpoint &&
                new URL(endpoint.url).origin ===
                  new URL(selectedConnection.endpoint).origin
              ) {
                endpoint.network =
                  selectedConnection.network === "internal"
                    ? "internal"
                    : "public";
                endpoint.allowLoopbackHttp =
                  selectedConnection.allowPlaintextCredentials;
              }
            }
            const configuredStatus = await saveConfiguration(
              authority,
              id,
              revision,
              setup,
              origin,
              dev,
              registration?.revision,
            );
            revision = configuredStatus.revision;
            selectedConnection = selected(authority, id, revision);
          }
        }
        const { row, prepared } = configured(id);
        if (alternative) {
          if (alternative.authentication.type !== "oauth-code") {
            throw oauthInput();
          }
          assertCatalogOAuthSetup(
            alternative.authentication.setup,
            prepared.setup,
          );
        }
        if (
          selectedConnection.adapter === "remote-mcp" &&
          row.resource !==
            mcpOAuthResource(
              selectedConnection.endpoint,
              prepared.setup.resource,
            )
        ) {
          throw oauthInput();
        }
        if (
          prepared.origin !== origin ||
          prepared.callback !==
            callback(
              origin,
              row.issuer,
              row.appId,
              selectedConnection.workspaceId,
            )
        ) {
          throw oauthInput();
        }
        return startPrepared(
          authority,
          id,
          revision,
          row,
          prepared,
          dev,
          () => {
            assertConnectionAuthority(authority);
            selected(authority, id, revision);
          },
        );
      });
    },
    async complete(
      authority: UpstreamConnectionAuthority,
      bindingId: string,
      flowBindings: ReadonlyMap<string, readonly string[]>,
      origin: string,
      dev: boolean,
      input: unknown,
    ) {
      return work.run(async () => {
        assertConnectionAuthority(authority);
        const parsed = upstreamOAuthCompleteSchema.safeParse(input);
        if (!parsed.success) {
          throw callbackFailed();
        }
        const params = new URLSearchParams(parsed.data.query);
        const state = params.get("state");
        if (!state || !/^[A-Za-z0-9_-]{43}$/.test(state)) {
          throw callbackFailed();
        }
        const row = db
          .select()
          .from(upstreamOAuthAttempt)
          .where(eq(upstreamOAuthAttempt.stateDigest, digest(state)))
          .get();
        if (!row || row.bindingId !== bindingId) {
          throw callbackFailed();
        }
        const attempt = currentAttempt(
          authority,
          row.id,
          flowBindings,
          "pending",
        );
        const payload = attemptPayloadSchema.parse(
          secrets.decrypt(
            `attempt:${row.id}`,
            attemptBinding(attempt),
            attempt.encrypted,
          ),
        );
        const { prepared, codeVerifier } = payload;
        assertWorkspaceOAuthNetwork(attempt.workspaceId, prepared.setup);
        assertUpstreamOAuthOrigin(origin);
        if (prepared.origin !== origin) {
          throw callbackFailed();
        }
        const allowed = new Set([
          "state",
          "code",
          "iss",
          "error",
          "error_description",
          "error_uri",
          ...prepared.setup.ignoredCallbackParameters,
        ]);
        for (const [name, value] of params) {
          if (
            !allowed.has(name) ||
            params.getAll(name).length !== 1 ||
            value.length > 4096
          ) {
            throw callbackFailed();
          }
        }
        const [issuerError] = await tryCatch(() => {
          return validateAuthorizationResponseIssuer({
            iss: params.get("iss") ?? undefined,
            expectedIssuer: prepared.setup.issuer,
            issParameterSupported:
              prepared.metadata
                .authorization_response_iss_parameter_supported === true,
          });
        });
        if (
          issuerError ||
          prepared.client.issuer !== attempt.issuer ||
          prepared.metadata.issuer !== attempt.issuer ||
          prepared.callback !==
            callback(
              origin,
              attempt.issuer,
              attempt.appId,
              attempt.workspaceId,
            ) ||
          (params.has("error") && params.has("code")) ||
          (!params.has("error") && !params.get("code"))
        ) {
          throw callbackFailed();
        }
        await coordinator.run(() => {
          currentAttempt(authority, row.id, flowBindings, "pending");
          db.update(upstreamOAuthAttempt)
            .set({ status: "consumed", encrypted: "" })
            .where(eq(upstreamOAuthAttempt.id, row.id))
            .run();
        });
        if (params.has("error")) {
          throw callbackFailed();
        }
        const [error, grant] = await tryCatch(async () => {
          let providerIdentity: typeof grantSchema._output.providerIdentity;
          const tokens = await exchangeAuthorization(attempt.issuer, {
            metadata: prepared.metadata,
            clientInformation: prepared.client,
            authorizationCode: params.get("code") ?? "",
            ...(params.has("iss") ? { iss: params.get("iss") ?? "" } : {}),
            codeVerifier,
            redirectUri: prepared.callback,
            ...(prepared.resource ? { resource: prepared.resource } : {}),
            addClientAuthentication: exactClientAuthentication(prepared),
            fetchFn: oauthTokenFetch(
              prepared,
              dev,
              budget(),
              () => {
                currentAttempt(authority, row.id, flowBindings, "consumed");
              },
              (identity) => {
                providerIdentity = identity;
              },
            ),
          });
          return {
            ...checkedGrant(prepared, { ...tokens, issuer: attempt.issuer }),
            providerIdentity,
          };
        });
        if (error) {
          throw callbackFailed();
        }
        return coordinator.run(() => {
          currentAttempt(authority, row.id, flowBindings, "consumed");
          db.update(upstreamOAuthAttempt)
            .set({
              status: "staged",
              encrypted: secrets.encrypt(
                `staged:${row.id}`,
                attemptBinding(attempt),
                grant,
              ),
            })
            .where(eq(upstreamOAuthAttempt.id, row.id))
            .run();
          return {
            ...preview(attempt, grant),
            ...(attempt.workspaceId
              ? { workspaceId: attempt.workspaceId }
              : {}),
          };
        });
      });
    },
    preview(
      authority: UpstreamConnectionAuthority,
      id: string,
      attemptId: string,
      flowBindings: ReadonlyMap<string, readonly string[]>,
    ) {
      const row = currentAttempt(authority, attemptId, flowBindings, "staged");
      if (row.connectionId !== id) {
        throw callbackFailed();
      }
      const grant = grantSchema.parse(
        secrets.decrypt(`staged:${row.id}`, attemptBinding(row), row.encrypted),
      );
      return preview(row, grant);
    },
    async confirm(
      authority: UpstreamConnectionAuthority,
      flowBindings: ReadonlyMap<string, readonly string[]>,
      input: unknown,
    ) {
      return work.run(async () => {
        const parsed = upstreamOAuthConfirmSchema.safeParse(input);
        if (!parsed.success) {
          throw callbackFailed();
        }
        return coordinator.run(() => {
          const { id, revision, attemptId } = parsed.data;
          const attempt = currentAttempt(
            authority,
            attemptId,
            flowBindings,
            "staged",
          );
          if (
            attempt.catalogUpdateId !== null ||
            attempt.connectionId !== id ||
            attempt.connectionRevision !== revision
          ) {
            throw callbackFailed();
          }
          const saved = selected(authority, id, revision);
          restoreConnectionGate(db, id, "consent");
          const grant = grantSchema.parse(
            secrets.decrypt(
              `staged:${attemptId}`,
              attemptBinding(attempt),
              attempt.encrypted,
            ),
          );
          assertWorkspaceOAuthNetwork(
            attempt.workspaceId,
            grant.prepared.setup,
          );
          if (preview(attempt, grant).requiredScopesMissing) {
            throw new OperationError(
              "UPSTREAM_OAUTH_SCOPES_MISSING",
              "Required upstream scopes are missing. Cancel this attempt and authorize again; previous working credentials remain in place.",
            );
          }
          const generation = saved.credentialGeneration + 1;
          const encrypted = secrets.encrypt(
            "grant",
            {
              connectionId: id,
              issuer: attempt.issuer,
              appId: attempt.appId,
              resource: attempt.resource,
              generation,
            },
            grant,
          );
          const providerResource =
            grant.providerIdentity?.resource ?? attempt.resource;
          const subject = grant.providerIdentity?.subject;
          const provenance = workspaceCredentialProvenance(
            db,
            authority,
            saved,
            null,
            generation,
            {
              issuer: attempt.issuer,
              ...(providerResource ? { resource: providerResource } : {}),
              ...(subject ? { subject } : {}),
            },
          );
          db.transaction(() => {
            restoredConnectionVerified(db, id, "consent");
            db.update(connection)
              .set({
                encryptedCredential: encrypted,
                credentialStatus: "ready",
                workspaceCredentialProvenance: provenance,
                workspaceCredentialPaused: false,
                oauthBinding: {
                  issuer: attempt.issuer,
                  appId: attempt.appId,
                  resource: attempt.resource,
                },
                oauthRefreshPending: false,
                credentialGeneration: generation,
                credentialRevision: saved.credentialRevision + 1,
                targetRevision: saved.targetRevision + 1,
                revision: revision + 1,
              })
              .where(eq(connection.id, id))
              .run();
            db.delete(upstreamOAuthAttempt)
              .where(eq(upstreamOAuthAttempt.id, attemptId))
              .run();
            db.update(connectionTool)
              .set({
                available: false,
                reason: "OAuth grant changed. Probe this Connection again.",
              })
              .where(eq(connectionTool.connectionId, id))
              .run();
          });
          return {
            connectionId: id,
            revision: revision + 1,
            applied: true as const,
          };
        });
      });
    },
    cancel(authority: ConnectionAuthority, input: unknown) {
      assertConnectionAuthority(authority);
      const parsed = upstreamOAuthCancelSchema.safeParse(input);
      if (!parsed.success) {
        throw callbackFailed();
      }
      return coordinator.run(() => {
        assertConnectionAuthority(authority);
        selected(authority, parsed.data.id);
        db.delete(upstreamOAuthAttempt)
          .where(
            and(
              eq(upstreamOAuthAttempt.id, parsed.data.attemptId),
              eq(upstreamOAuthAttempt.connectionId, parsed.data.id),
            ),
          )
          .run();
        return { cancelled: true as const };
      });
    },
    disconnect(authority: ConnectionAuthority, input: unknown) {
      const parsed = upstreamOAuthStartSchema.safeParse(input);
      if (!parsed.success) {
        throw oauthInput();
      }
      return coordinator.run(() => {
        assertConnectionAuthority(authority);
        const saved = selected(authority, parsed.data.id, parsed.data.revision);
        db.transaction(() => {
          db.update(connection)
            .set({
              encryptedCredential: null,
              workspaceCredentialProvenance: null,
              workspaceCredentialPaused: workspaceConnectionIsPaused(db, saved),
              oauthBinding: null,
              oauthRefreshPending: false,
              credentialStatus: "reauth-required",
              credentialGeneration: saved.credentialGeneration + 1,
              credentialRevision: saved.credentialRevision + 1,
              targetRevision: saved.targetRevision + 1,
              revision: saved.revision + 1,
            })
            .where(eq(connection.id, saved.id))
            .run();
          db.delete(upstreamOAuthAttempt)
            .where(eq(upstreamOAuthAttempt.connectionId, saved.id))
            .run();
          db.delete(upstreamOAuthSetup)
            .where(eq(upstreamOAuthSetup.connectionId, saved.id))
            .run();
          db.update(connectionTool)
            .set({
              available: false,
              reason: "Connection disconnected. Authorize again.",
            })
            .where(eq(connectionTool.connectionId, saved.id))
            .run();
        });
        return {
          disconnected: true as const,
          remoteRevocation: "not-requested" as const,
          revision: saved.revision + 1,
        };
      });
    },
    acquire: credentials.acquire,
    profile: credentials.profile,
    appliedSetup: credentials.publicSetup,
  };
}
function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}
function callbackFailed() {
  return new OperationError(
    "UPSTREAM_OAUTH_CALLBACK_FAILED",
    "Upstream authorization could not be completed. Return to Connections and start a new authorization. Previous working credentials remain in place.",
  );
}

function authorizationPage(
  origin: string,
  id: string,
  workspaceId: string | null,
) {
  return workspaceId
    ? `${origin}/workspaces/${workspaceId}/connections/${id}/authentication`
    : `${origin}/connections?connection=${id}`;
}
