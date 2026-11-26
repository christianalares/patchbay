import { refreshAuthorization } from "@modelcontextprotocol/client";
import { publicOAuthSetup } from "@patchbay/contracts";
import { tryCatch } from "@patchbay/utils";
import { eq } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type { BackupFence } from "./backup-fence.js";
import type { createConsumerCoordinator } from "./consumer-coordinator.js";
import { restoreConnectionGate } from "./restore-repairs.js";
import { connection } from "./schema.js";
import {
  assertUpstreamOAuthOrigin,
  checkedGrant,
  endpointSettings,
  exactClientAuthentication,
  grantSchema,
} from "./upstream-oauth-profile.js";
import {
  upstreamOAuthSecretStore,
  upstreamReconnect,
} from "./upstream-oauth-secret.js";

import { oauthTokenFetch } from "./upstream-oauth-token.js";
import {
  assertWorkspaceConnectionNetwork,
  assertWorkspaceOAuthNetwork,
} from "./workspace-connection-network.js";

type SavedConnection = typeof connection.$inferSelect;
export function createUpstreamOAuthCredentials(
  db: BetterSQLite3Database,
  key: Buffer,
  installationId: string,
  coordinator: ReturnType<typeof createConsumerCoordinator>,
  development: boolean,
  shutdown: AbortSignal,
  work: BackupFence,
) {
  const secrets = upstreamOAuthSecretStore(key, installationId);
  const refreshing = new Map<string, Promise<void>>();
  function current(observed: SavedConnection, assertCurrent: () => void) {
    assertCurrent();
    restoreConnectionGate(db, observed.id, "test");
    const saved = db
      .select()
      .from(connection)
      .where(eq(connection.id, observed.id))
      .get();
    if (
      saved?.credentialType !== "oauth" ||
      saved.credentialGeneration !== observed.credentialGeneration ||
      saved.credentialStatus !== "ready" ||
      !saved.encryptedCredential ||
      !saved.oauthBinding
    ) {
      throw upstreamReconnect();
    }
    return saved;
  }
  function binding(saved: SavedConnection) {
    if (!saved.oauthBinding) {
      throw upstreamReconnect();
    }
    return {
      connectionId: saved.id,
      ...saved.oauthBinding,
      generation: saved.credentialGeneration,
    };
  }
  function grant(saved: SavedConnection) {
    const checked = grantSchema.parse(
      secrets.decrypt("grant", binding(saved), saved.encryptedCredential ?? ""),
    );
    if (
      checked.tokens.issuer !== saved.oauthBinding?.issuer ||
      checked.prepared.client.issuer !== checked.tokens.issuer ||
      checked.prepared.metadata.issuer !== checked.tokens.issuer ||
      checked.prepared.setup.issuer !== checked.tokens.issuer ||
      checked.prepared.setup.appId !== saved.oauthBinding.appId ||
      (checked.prepared.resource ?? "") !== saved.oauthBinding.resource
    ) {
      throw upstreamReconnect();
    }
    const scopes = checked.scopeEvidence;
    if (
      scopes &&
      checked.prepared.setup.scopes.some((scope) => {
        return !scopes.includes(scope);
      })
    ) {
      throw upstreamReconnect();
    }
    return checked;
  }
  async function rotate(
    saved: SavedConnection,
    signal: AbortSignal,
    assertCurrent: () => void,
  ) {
    return work.run(async () => {
      const [error] = await tryCatch(async () => {
        const prior = grant(saved);
        assertWorkspaceConnectionNetwork(saved.workspaceId, saved);
        assertWorkspaceOAuthNetwork(saved.workspaceId, prior.prepared.setup);
        if (saved.oauthRefreshPending || !prior.tokens.refresh_token) {
          throw upstreamReconnect();
        }
        await coordinator.run(() => {
          const latest = current(saved, assertCurrent);
          if (
            latest.credentialRevision !== saved.credentialRevision ||
            latest.oauthRefreshPending
          ) {
            throw upstreamReconnect();
          }
          db.update(connection)
            .set({ oauthRefreshPending: true })
            .where(eq(connection.id, saved.id))
            .run();
        });
        const prepared = prior.prepared;
        const budget = AbortSignal.any([
          signal,
          shutdown,
          AbortSignal.timeout(10_000),
        ]);
        const tokens = await refreshAuthorization(prepared.setup.issuer, {
          metadata: prepared.metadata,
          clientInformation: prepared.client,
          refreshToken: prior.tokens.refresh_token,
          ...(prepared.resource ? { resource: prepared.resource } : {}),
          addClientAuthentication: exactClientAuthentication(prepared),
          fetchFn: oauthTokenFetch(prepared, development, budget, () => {
            const latest = current(saved, assertCurrent);
            if (
              latest.credentialRevision !== saved.credentialRevision ||
              !latest.oauthRefreshPending
            ) {
              throw upstreamReconnect();
            }
          }),
        });
        const replacement = checkedGrant(prepared, {
          ...tokens,
          issuer: prepared.setup.issuer,
        });
        const scopes = replacement.tokens.scope?.split(" ").filter(Boolean);
        const reviewedScopes = prior.scopeEvidence ?? prepared.setup.scopes;
        if (
          scopes &&
          JSON.stringify([...new Set(scopes)].sort()) !==
            JSON.stringify([...new Set(reviewedScopes)].sort())
        ) {
          throw upstreamReconnect();
        }
        // Keep scope evidence separate so the SDK token object stays verbatim.
        if (replacement.tokens.scope === undefined) {
          replacement.scopeEvidence = prior.scopeEvidence;
        }
        if (
          replacement.expiresAt !== null &&
          replacement.expiresAt <= Date.now()
        ) {
          throw upstreamReconnect();
        }
        if (
          scopes &&
          prepared.setup.scopes.some((scope) => {
            return !scopes.includes(scope);
          })
        ) {
          throw upstreamReconnect();
        }
        const encrypted = secrets.encrypt("grant", binding(saved), replacement);
        await coordinator.run(() => {
          const latest = current(saved, assertCurrent);
          if (
            latest.credentialRevision !== saved.credentialRevision ||
            !latest.oauthRefreshPending
          ) {
            throw upstreamReconnect();
          }
          db.update(connection)
            .set({
              encryptedCredential: encrypted,
              credentialRevision: saved.credentialRevision + 1,
              oauthRefreshPending: false,
            })
            .where(eq(connection.id, saved.id))
            .run();
        });
      });
      if (error) {
        // If even this commit fails, the preflight marker still prevents replay after restart.
        await coordinator.run(() => {
          const latest = db
            .select()
            .from(connection)
            .where(eq(connection.id, saved.id))
            .get();
          if (latest?.credentialGeneration === saved.credentialGeneration) {
            db.update(connection)
              .set({ credentialStatus: "reauth-required" })
              .where(eq(connection.id, saved.id))
              .run();
          }
        });
        throw upstreamReconnect();
      }
    });
  }
  return {
    publicSetup(saved: SavedConnection) {
      if (!saved.encryptedCredential) {
        return null;
      }
      const value = grant(saved);
      return {
        setup: {
          ...publicOAuthSetup(value.prepared.setup),
          resource: value.prepared.resource,
          clientId: value.prepared.client.client_id,
        },
        origin: value.prepared.origin,
        registeredCallback: value.prepared.callback,
      };
    },
    profile(saved: SavedConnection) {
      if (!saved.encryptedCredential || saved.credentialStatus !== "ready") {
        return undefined;
      }
      const value = grant(saved);
      return {
        issuer: value.prepared.setup.issuer,
        authorizationEndpoint: value.prepared.setup.authorizationEndpoint.url,
        tokenEndpoint: value.prepared.setup.tokenEndpoint.url,
        scopes: value.scopeEvidence ?? value.prepared.setup.scopes,
        reportedScopes: value.scopeEvidence,
        expiresAt: value.expiresAt,
        refreshTokenAvailable: !!value.tokens.refresh_token,
        resource: value.prepared.resource ?? null,
      };
    },
    async acquire(
      observed: SavedConnection,
      signal: AbortSignal,
      assertCurrent: () => void,
    ) {
      let saved = current(observed, assertCurrent);
      const lock = JSON.stringify([
        saved.id,
        saved.oauthBinding?.issuer,
        saved.credentialGeneration,
      ]);
      let pending = refreshing.get(lock);
      if (!pending) {
        const prior = grant(saved);
        assertWorkspaceConnectionNetwork(saved.workspaceId, saved);
        assertWorkspaceOAuthNetwork(saved.workspaceId, prior.prepared.setup);
        assertUpstreamOAuthOrigin(prior.prepared.origin);
        endpointSettings(prior.prepared.setup.tokenEndpoint, development);
        if (
          saved.oauthRefreshPending ||
          (prior.expiresAt !== null && prior.expiresAt <= Date.now() + 60_000)
        ) {
          pending = Promise.resolve().then(() => {
            return rotate(saved, signal, assertCurrent);
          });
          refreshing.set(lock, pending);
          const cleanup = pending.finally(() => {
            if (refreshing.get(lock) === pending) {
              refreshing.delete(lock);
            }
          });
          void cleanup.catch(() => {});
        }
      }
      if (pending) {
        await pending;
      }
      saved = current(observed, assertCurrent);
      if (saved.oauthRefreshPending) {
        throw upstreamReconnect();
      }
      return { saved, secret: grant(saved).tokens.access_token };
    },
  };
}
