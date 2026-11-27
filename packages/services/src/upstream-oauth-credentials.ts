import { refreshAuthorization } from "@modelcontextprotocol/client";
import { publicOAuthSetup } from "@patchbay/contracts";
import { tryCatch } from "@patchbay/utils";
import { and, eq } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type { BackupFence } from "./backup-fence.js";
import type { createConsumerCoordinator } from "./consumer-coordinator.js";
import { restoreConnectionGate } from "./restore-repairs.js";
import { connection } from "./schema.js";
import { assertWorkspaceConnectionActive } from "./shared-connection-credentials.js";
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
type WithdrawnRefresh = { error: unknown };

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
  const refreshing = new Map<string, Promise<WithdrawnRefresh | undefined>>();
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
    assertWorkspaceConnectionActive(db, saved);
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
      const { oauthBinding, encryptedCredential } = saved;
      if (!oauthBinding || !encryptedCredential) {
        throw upstreamReconnect();
      }
      const exactCredential = and(
        eq(connection.id, saved.id),
        eq(connection.credentialType, "oauth"),
        eq(connection.credentialStatus, "ready"),
        eq(connection.workspaceCredentialPaused, false),
        eq(connection.oauthBinding, oauthBinding),
        eq(connection.encryptedCredential, encryptedCredential),
        eq(connection.credentialGeneration, saved.credentialGeneration),
        eq(connection.credentialRevision, saved.credentialRevision),
      );
      const refreshState = (pending: boolean) =>
        and(exactCredential, eq(connection.oauthRefreshPending, pending));
      const attempt: {
        ownsMarker: boolean;
        handedOff: boolean;
        withdrawn?: WithdrawnRefresh;
      } = { ownsMarker: false, handedOff: false };
      function checkCaller() {
        try {
          assertCurrent();
        } catch (error) {
          attempt.withdrawn = { error };
          throw error;
        }
      }
      const [error] = await tryCatch(async () => {
        const prior = grant(saved);
        assertWorkspaceConnectionNetwork(saved.workspaceId, saved);
        assertWorkspaceOAuthNetwork(saved.workspaceId, prior.prepared.setup);
        if (saved.oauthRefreshPending || !prior.tokens.refresh_token) {
          throw upstreamReconnect();
        }
        await coordinator.run(() => {
          checkCaller();
          restoreConnectionGate(db, saved.id, "test");
          const marked = db
            .update(connection)
            .set({ oauthRefreshPending: true })
            .where(refreshState(false))
            .run();
          if (marked.changes !== 1) {
            throw upstreamReconnect();
          }
          attempt.ownsMarker = true;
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
            checkCaller();
            restoreConnectionGate(db, saved.id, "test");
            const marked = db
              .select({ id: connection.id })
              .from(connection)
              .where(refreshState(true))
              .get();
            if (!marked) {
              throw upstreamReconnect();
            }
            // The guarded fetch starts the native request synchronously after this check.
            attempt.handedOff = true;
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
          // A verified provider rotation belongs to the Connection. Each caller
          // must still prove its own authority before receiving the replacement.
          const committed = db
            .update(connection)
            .set({
              encryptedCredential: encrypted,
              credentialRevision: saved.credentialRevision + 1,
              oauthRefreshPending: false,
            })
            .where(refreshState(true))
            .run();
          if (committed.changes !== 1) {
            throw upstreamReconnect();
          }
        });
      });
      if (!error) {
        return undefined;
      }
      if (attempt.withdrawn && !attempt.handedOff) {
        if (attempt.ownsMarker) {
          await coordinator.run(() => {
            db.update(connection)
              .set({ oauthRefreshPending: false })
              .where(refreshState(true))
              .run();
          });
        }
        return attempt.withdrawn;
      }
      // If even this commit fails, the preflight marker still prevents replay after restart.
      await coordinator.run(() => {
        db.update(connection)
          .set({ credentialStatus: "reauth-required" })
          .where(refreshState(attempt.ownsMarker || saved.oauthRefreshPending))
          .run();
      });
      throw upstreamReconnect();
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
      while (true) {
        const saved = current(observed, assertCurrent);
        const lock = JSON.stringify([
          saved.id,
          saved.oauthBinding?.issuer,
          saved.credentialGeneration,
        ]);
        let pending = refreshing.get(lock);
        const startedRefresh = !pending;
        if (!pending) {
          const prior = grant(saved);
          assertWorkspaceConnectionNetwork(saved.workspaceId, saved);
          assertWorkspaceOAuthNetwork(saved.workspaceId, prior.prepared.setup);
          assertUpstreamOAuthOrigin(prior.prepared.origin);
          endpointSettings(prior.prepared.setup.tokenEndpoint, development);
          if (
            !saved.oauthRefreshPending &&
            (prior.expiresAt === null || prior.expiresAt > Date.now() + 60_000)
          ) {
            return { saved, secret: prior.tokens.access_token };
          }
          pending = Promise.resolve().then(() =>
            rotate(saved, signal, assertCurrent),
          );
          refreshing.set(lock, pending);
          const cleanup = pending.finally(() => {
            if (refreshing.get(lock) === pending) {
              refreshing.delete(lock);
            }
          });
          void cleanup.catch(() => {});
        }
        const withdrawn = await pending;
        if (withdrawn) {
          if (startedRefresh) {
            throw withdrawn.error;
          }
          // A sibling's local denial did not consume the refresh token.
          signal.throwIfAborted();
          continue;
        }
        const refreshed = current(observed, assertCurrent);
        if (refreshed.oauthRefreshPending) {
          throw upstreamReconnect();
        }
        return {
          saved: refreshed,
          secret: grant(refreshed).tokens.access_token,
        };
      }
    },
  };
}
