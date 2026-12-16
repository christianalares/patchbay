import { setTimeout as delay } from 'node:timers/promises'
import { refreshAuthorization } from '@modelcontextprotocol/client'
import { tryCatch } from '@patchbay/utils'
import { eq } from 'drizzle-orm'
import { canonical } from './catalog-validation.js'
import {
  type createConsumerCoordinator,
  dispatchUnderConsumerAuthority,
} from './consumer-coordinator.js'
import type { PostgresDatabase } from './postgres-database.js'
import { connection } from './postgres-schema.js'
import { googleWorkspaceClientSecret } from './provider-definitions/google-workspace.js'
import type { GoogleOAuthClient } from './server-configuration.js'
import { checkedGrant, exactClientAuthentication, grantSchema } from './upstream-oauth-profile.js'
import {
  type OAuthSecretBinding,
  upstreamOAuthSecretStore,
  upstreamReconnect,
} from './upstream-oauth-secret.js'
import { oauthTokenFetch } from './upstream-oauth-token.js'

type Saved = typeof connection.$inferSelect
type GrantBinding = Pick<Saved, 'id' | 'credentialGeneration' | 'oauthBinding'>
type Grant = typeof grantSchema._output

export function postgresGrantBinding(saved: GrantBinding): OAuthSecretBinding {
  const binding = saved.oauthBinding
  if (!binding) {
    throw upstreamReconnect()
  }

  return {
    issuer: binding.issuer,
    appId: binding.appId,
    resource: binding.resource,
    connectionId: saved.id,
    generation: saved.credentialGeneration,
  }
}

export function assertPostgresOAuthGrant(saved: GrantBinding, value: Grant) {
  const binding = saved.oauthBinding
  const { clientId: _clientId, clientSecret: _clientSecret, ...setup } = value.prepared.setup
  if (
    !binding ||
    (value.prepared.resource ?? '') !== binding.resource ||
    canonical(setup) !== canonical(binding.setup)
  ) {
    throw upstreamReconnect()
  }
}

export function postgresOAuthProfile(
  setup: Omit<Grant['prepared']['setup'], 'clientId' | 'clientSecret'>,
  grant?: Grant,
) {
  return {
    issuer: setup.issuer,
    authorizationEndpoint: setup.authorizationEndpoint.url,
    tokenEndpoint: setup.tokenEndpoint.url,
    scopes: grant?.scopeEvidence ?? setup.scopes,
    reportedScopes: grant?.scopeEvidence ?? null,
    expiresAt: grant?.expiresAt ?? null,
    refreshTokenAvailable: !!grant?.tokens.refresh_token,
    resource: grant?.prepared.resource ?? setup.resource ?? null,
  }
}

export function createPostgresUpstreamCredentials(
  storage: PostgresDatabase,
  coordinator: ReturnType<typeof createConsumerCoordinator>,
  key: Buffer,
  installationId: string,
  googleOAuthClient?: GoogleOAuthClient,
) {
  const secrets = upstreamOAuthSecretStore(key, installationId)

  function grant(saved: Saved) {
    if (!saved.encryptedCredential) {
      throw upstreamReconnect()
    }

    const binding = postgresGrantBinding(saved)
    const value = grantSchema.parse(secrets.decrypt('grant', binding, saved.encryptedCredential))
    assertPostgresOAuthGrant(saved, value)

    return value
  }

  function encrypt(saved: Saved, value: Grant) {
    assertPostgresOAuthGrant(saved, value)

    return secrets.encrypt('grant', postgresGrantBinding(saved), value)
  }

  function sameCredential(current: Saved, saved: Saved) {
    return (
      current.credentialRevision === saved.credentialRevision &&
      current.credentialGeneration === saved.credentialGeneration &&
      current.credentialStatus === 'ready' &&
      current.encryptedCredential === saved.encryptedCredential
    )
  }

  async function rotate(
    saved: Saved,
    prior: Grant,
    read: () => Promise<Saved>,
    signal: AbortSignal,
  ) {
    const refreshToken = prior.tokens.refresh_token
    if (!refreshToken) {
      throw upstreamReconnect()
    }

    const reserved = await coordinator.run(() =>
      storage.transaction(async (db) => {
        const current = await read()
        if (
          current.revision !== saved.revision ||
          !sameCredential(current, saved) ||
          current.oauthRefreshPending
        ) {
          return false
        }

        await db
          .update(connection)
          .set({ oauthRefreshPending: true })
          .where(eq(connection.id, saved.id))
        return true
      }),
    )

    if (!reserved) {
      return
    }

    let handedOff = false
    const { prepared } = prior
    const [error, replacement] = await tryCatch(async () => {
      const tokens = await refreshAuthorization(prepared.setup.issuer, {
        metadata: prepared.metadata,
        clientInformation: prepared.client,
        refreshToken,
        ...(prepared.resource ? { resource: prepared.resource } : {}),
        addClientAuthentication: exactClientAuthentication(
          prepared,
          googleWorkspaceClientSecret(saved, googleOAuthClient, prepared.client.client_id),
        ),
        fetchFn: oauthTokenFetch(
          prepared,
          false,
          signal,
          () => signal.throwIfAborted(),
          undefined,
          (start) =>
            dispatchUnderConsumerAuthority(
              coordinator,
              async () => {
                const current = await read()
                if (
                  current.revision !== saved.revision ||
                  !sameCredential(current, saved) ||
                  !current.oauthRefreshPending
                ) {
                  throw upstreamReconnect()
                }
                signal.throwIfAborted()
              },
              () => {
                handedOff = true
                return start()
              },
            ),
        ),
      })

      const next = checkedGrant(prepared, {
        ...tokens,
        refresh_token: tokens.refresh_token ?? refreshToken,
        issuer: prepared.setup.issuer,
      })
      const previousScopes = prior.scopeEvidence ?? prepared.setup.scopes
      if (
        (next.scopeEvidence &&
          JSON.stringify([...new Set(next.scopeEvidence)].sort()) !==
            JSON.stringify([...new Set(previousScopes)].sort())) ||
        (next.expiresAt !== null && next.expiresAt <= Date.now())
      ) {
        throw upstreamReconnect()
      }

      return {
        ...next,
        scopeEvidence: next.scopeEvidence ?? prior.scopeEvidence,
        providerIdentity: prior.providerIdentity,
      }
    })

    await coordinator.run(() =>
      storage.transaction(async (db) => {
        const [current] = await db.select().from(connection).where(eq(connection.id, saved.id))
        if (!current || !sameCredential(current, saved) || !current.oauthRefreshPending) {
          throw upstreamReconnect()
        }

        await db
          .update(connection)
          .set({
            oauthRefreshPending: false,
            ...(replacement
              ? {
                  encryptedCredential: encrypt(saved, replacement),
                  credentialRevision: saved.credentialRevision + 1,
                }
              : handedOff
                ? { credentialStatus: 'reauth-required' }
                : {}),
          })
          .where(eq(connection.id, saved.id))
      }),
    )
    if (error) {
      throw handedOff ? upstreamReconnect() : error
    }
  }

  async function acquire(read: () => Promise<Saved>, signal: AbortSignal) {
    const budget = AbortSignal.any([signal, storage.ownershipLost, AbortSignal.timeout(10_000)])
    const [error, result] = await tryCatch(async () => {
      while (!budget.aborted) {
        const saved = await coordinator.run(read)
        if (saved.oauthRefreshPending) {
          await delay(50, undefined, { signal: budget })
          continue
        }

        const value = grant(saved)
        if (value.expiresAt === null || value.expiresAt > Date.now() + 5_000) {
          return {
            saved,
            secret: value.tokens.access_token,
            profile: postgresOAuthProfile(value.prepared.setup, value),
          }
        }

        await rotate(saved, value, read, budget)
      }

      throw upstreamReconnect()
    })
    if (error) {
      throw budget.aborted && !signal.aborted ? upstreamReconnect() : error
    }

    return result
  }

  return { grant, encrypt, acquire }
}

export type PostgresUpstreamCredentials = ReturnType<typeof createPostgresUpstreamCredentials>
