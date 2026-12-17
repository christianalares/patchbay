import { randomBytes, randomUUID } from 'node:crypto'
import {
  exchangeAuthorization,
  startAuthorization,
  validateAuthorizationResponseIssuer,
} from '@modelcontextprotocol/client'
import {
  bundledOAuthStartSchema,
  publicOAuthSetup,
  upstreamOAuthCancelSchema,
  upstreamOAuthCompleteSchema,
  upstreamOAuthConfirmSchema,
  upstreamOAuthSetupSchema,
  upstreamOAuthStartSchema,
} from '@patchbay/contracts'
import { OperationError, tryCatch } from '@patchbay/utils'
import { eq, lt } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { z } from 'zod'
import { digest } from './catalog-validation.js'
import {
  type createConsumerCoordinator,
  dispatchUnderConsumerAuthority,
} from './consumer-coordinator.js'
import { customMcpAppId } from './custom-mcp-oauth.js'
import { isSlackWebApiOAuth, postgresUpstreamOAuthCallback } from './oauth-guidance.js'
import { type PostgresWorkspaceAuthority, requireWorkspaceAccess } from './postgres-auth.js'
import {
  connectionInWorkspace,
  connectionPaused,
  installObservation,
} from './postgres-connection-state.js'
import type { PostgresDatabase } from './postgres-database.js'
import { postgresConnectionRepair, setPostgresConnectionRepair } from './postgres-recovery-state.js'
import { connection, upstreamOauthAttempt } from './postgres-schema.js'
import {
  type PostgresUpstreamCredentials,
  postgresGrantBinding,
} from './postgres-upstream-credentials.js'
import {
  googleWorkspaceClientSecret,
  googleWorkspaceOAuth,
} from './provider-definitions/google-workspace.js'
import { restoreReviewRequired } from './restore-repairs.js'
import type { GoogleOAuthClient } from './server-configuration.js'
import { bindWorkspaceCredentialProvenance } from './shared-connection-credentials.js'
import {
  assertUpstreamOAuthOrigin,
  checkedGrant,
  exactClientAuthentication,
  grantSchema,
  oauthInput,
  preparedSetupSchema,
} from './upstream-oauth-profile.js'
import { prepareUpstreamOAuth } from './upstream-oauth-protocol.js'
import { upstreamOAuthSecretStore } from './upstream-oauth-secret.js'
import { oauthTokenFetch } from './upstream-oauth-token.js'
import {
  assertWorkspaceConnectionNetwork,
  assertWorkspaceOAuthNetwork,
} from './workspace-connection-network.js'

type Saved = typeof connection.$inferSelect
type Attempt = typeof upstreamOauthAttempt.$inferSelect
type Grant = typeof grantSchema._output
type Flows = ReadonlyMap<string, readonly string[]>
const pendingPayload = z.object({ prepared: preparedSetupSchema, codeVerifier: z.string() })

function authorizationFailed() {
  return new OperationError(
    'UPSTREAM_OAUTH_CALLBACK_FAILED',
    'Start authorization again from this Connection.',
  )
}

function exactScopes(grant: Grant) {
  const expected = grant.prepared.setup.scopes
  const actual = new Set(grant.scopeEvidence)

  return actual.size === expected.length && expected.every((scope) => actual.has(scope))
}

export function createPostgresUpstreamOAuth(
  storage: PostgresDatabase,
  coordinator: ReturnType<typeof createConsumerCoordinator>,
  credentials: PostgresUpstreamCredentials,
  key: Buffer,
  installationId: string,
  slackClientId?: string,
  googleOAuthClient?: GoogleOAuthClient,
) {
  const secrets = upstreamOAuthSecretStore(key, installationId)
  const budget = () => AbortSignal.any([storage.ownershipLost, AbortSignal.timeout(10_000)])

  function setupFor(saved: Saved) {
    if (saved.credentialType !== 'oauth' || !saved.oauthBinding) {
      throw oauthInput()
    }

    return saved.oauthBinding.setup
  }

  async function selected(db: NodePgDatabase, authority: PostgresWorkspaceAuthority, id: string) {
    await authority.assertWorkspace('manage')
    const saved = await connectionInWorkspace(db, authority.workspaceId, id)
    const repair = await postgresConnectionRepair(db, id)
    if (repair?.state === 'review-required') {
      throw restoreReviewRequired()
    }
    assertWorkspaceConnectionNetwork(saved.workspaceId, saved)

    return saved
  }

  async function currentAttempt(
    db: NodePgDatabase,
    authority: PostgresWorkspaceAuthority,
    row: Attempt,
    flows: Flows,
    status: Attempt['status'],
  ) {
    const saved = await selected(db, authority, row.connectionId)
    assertAttemptFlow(row, flows, status)
    if (
      row.connectionRevision !== saved.revision ||
      row.userId !== authority.userId ||
      row.sessionId !== authority.sessionId ||
      row.epoch !== authority.epoch
    ) {
      throw authorizationFailed()
    }

    return saved
  }

  function assertAttemptFlow(row: Attempt, flows: Flows, status: Attempt['status']) {
    const proofs = flows.get(row.id) ?? []
    if (
      row.status !== status ||
      row.expiresAt <= Date.now() ||
      proofs.length !== 1 ||
      digest(proofs[0] ?? '') !== row.flowDigest
    ) {
      throw authorizationFailed()
    }
  }

  async function attemptById(db: NodePgDatabase, id: string) {
    const [row] = await db
      .select()
      .from(upstreamOauthAttempt)
      .where(eq(upstreamOauthAttempt.id, id))
    if (!row) {
      throw authorizationFailed()
    }

    return row
  }

  function preview(row: Attempt, saved: Saved, grant: Grant) {
    return {
      binding: publicOAuthSetup(grant.prepared.setup),
      attemptId: row.id,
      connectionId: row.connectionId,
      accountVerified: false as const,
      account: 'Unverified account' as const,
      resource: grant.providerIdentity?.resource ?? grant.prepared.resource ?? null,
      scopes: grant.scopeEvidence,
      unexpectedScopes: !!googleWorkspaceOAuth(saved) && !exactScopes(grant),
      requiredScopesMissing:
        grant.scopeEvidence !== null &&
        grant.prepared.setup.scopes.some((scope) => !grant.scopeEvidence?.includes(scope)),
      expiresAt: grant.expiresAt,
      refreshTokenAvailable: !!grant.tokens.refresh_token,
    }
  }

  return {
    status(authority: PostgresWorkspaceAuthority, id: string, origin: string) {
      return storage.transaction(async (db) => {
        const saved = await selected(db, authority, id)
        const setup = setupFor(saved)
        const grant = saved.encryptedCredential ? credentials.grant(saved) : null
        const expired = grant?.expiresAt != null && grant.expiresAt <= Date.now()
        const slack = isSlackWebApiOAuth(setup)
        const google = googleWorkspaceOAuth(saved)
        const managedApp = google ? 'google' : slack && slackClientId ? 'slack' : null
        const callback = postgresUpstreamOAuthCallback(
          origin,
          setup,
          saved.workspaceId,
          slackClientId,
        )

        return {
          revision: saved.revision,
          ...(setup.appId === customMcpAppId && {
            discovery: {
              issuer: setup.issuer,
              resource: setup.resource,
              authorizationEndpoint: setup.authorizationEndpoint,
              registrationEndpoint: setup.registrationEndpoint,
              tokenEndpoint: setup.tokenEndpoint,
              scopes: setup.scopes,
            },
          }),
          hasGrant: grant !== null,
          connected:
            !!grant &&
            (!expired || !!grant.tokens.refresh_token) &&
            saved.credentialStatus === 'ready' &&
            !saved.oauthRefreshPending &&
            !(await connectionPaused(db, saved)),
          needsApp:
            !managedApp &&
            setup.registration === 'preregistered' &&
            grant?.prepared.origin !== origin,
          managedApp,
          ...(google && { googleDataAccess: google.accessSummary }),
          preregistered: setup.registration === 'preregistered',
          clientSecretRequired: setup.clientAuthMethod !== 'none',
          callback,
          reconnectCallback:
            slack && grant?.prepared.origin === origin ? grant.prepared.callback : callback,
          scopes: grant?.scopeEvidence ?? null,
        }
      })
    },
    async start(authority: PostgresWorkspaceAuthority, origin: string, input: unknown) {
      const { id, revision, clientId, clientSecret } = bundledOAuthStartSchema.parse(input)
      const saved = await storage.transaction((db) => selected(db, authority, id))
      if (saved.revision !== revision) {
        throw authorizationFailed()
      }

      const bundled = setupFor(saved)
      const slack = isSlackWebApiOAuth(bundled)
      const google = googleWorkspaceOAuth(saved)
      if (google && !googleOAuthClient) {
        throw new OperationError(
          'CONFIG_INVALID',
          'The installation needs its Google OAuth app configured.',
        )
      }

      const managedClient = google
        ? googleOAuthClient
        : slack && slackClientId
          ? { clientId: slackClientId, clientSecret: undefined }
          : undefined

      if (managedClient && (clientId !== undefined || clientSecret !== undefined)) {
        throw new OperationError('INPUT_INVALID', 'This Connection uses the deployment OAuth app.')
      }

      const existing = saved.encryptedCredential && credentials.grant(saved).prepared
      const reuse =
        !google && !!existing && existing.origin === origin && !clientId && !clientSecret
      const setup = upstreamOAuthSetupSchema.parse({
        ...bundled,
        clientId: managedClient?.clientId ?? clientId,
        clientSecret: managedClient?.clientSecret ?? clientSecret,
      })
      const callback =
        slack && reuse
          ? existing.callback
          : postgresUpstreamOAuthCallback(origin, setup, saved.workspaceId, slackClientId)
      assertUpstreamOAuthOrigin(origin)
      assertWorkspaceOAuthNetwork(saved.workspaceId, setup)
      const assertSelected = async () => {
        const current = await storage.transaction((db) => selected(db, authority, id))
        if (current.revision !== revision) {
          throw authorizationFailed()
        }
      }
      const configured = reuse
        ? { ...existing, callback }
        : await prepareUpstreamOAuth(
            saved,
            setup,
            { origin, callback },
            false,
            budget,
            () => storage.ownershipLost.throwIfAborted(),
            (start) => dispatchUnderConsumerAuthority(coordinator, assertSelected, start),
          )
      const prepared = google
        ? preparedSetupSchema.parse({
            ...configured,
            setup: { ...configured.setup, clientSecret: undefined },
            client: { ...configured.client, client_secret: undefined },
          })
        : configured
      const state = randomBytes(32).toString('base64url')
      const flowProof = randomBytes(32).toString('base64url')
      const authorization = await startAuthorization(setup.issuer, {
        metadata: prepared.metadata,
        clientInformation: prepared.client,
        redirectUrl: prepared.callback,
        scope: prepared.setup.scopes.join(' '),
        state,
        ...(prepared.resource ? { resource: prepared.resource } : {}),
      })
      for (const [name, value] of Object.entries(prepared.setup.authorizationParameters)) {
        authorization.authorizationUrl.searchParams.set(name, value)
      }

      const attemptId = randomUUID()
      const expiresAt = Date.now() + 600_000
      await coordinator.run(() =>
        storage.transaction(async (db) => {
          const current = await selected(db, authority, id)
          if (current.revision !== revision) {
            throw authorizationFailed()
          }
          await db
            .delete(upstreamOauthAttempt)
            .where(lt(upstreamOauthAttempt.expiresAt, Date.now()))
          await db.delete(upstreamOauthAttempt).where(eq(upstreamOauthAttempt.connectionId, id))
          const pending = await db
            .select({ id: upstreamOauthAttempt.id })
            .from(upstreamOauthAttempt)
            .limit(32)
          if (pending.length >= 32) {
            throw new OperationError(
              'UPSTREAM_OAUTH_BUSY',
              'Finish or cancel a pending authorization before starting another.',
            )
          }
          await db.insert(upstreamOauthAttempt).values({
            id: attemptId,
            connectionId: id,
            connectionRevision: revision,
            userId: authority.userId,
            sessionId: authority.sessionId,
            epoch: authority.epoch,
            status: 'pending',
            expiresAt,
            stateDigest: digest(state),
            flowDigest: digest(flowProof),
            encrypted: secrets.encrypt(`attempt:${attemptId}`, postgresGrantBinding(current), {
              prepared,
              codeVerifier: authorization.codeVerifier,
            }),
          })
        }),
      )

      return {
        receipt: { attemptId, authorizationUrl: authorization.authorizationUrl.href, expiresAt },
        flowProof,
      }
    },
    async complete(
      authorize: (workspaceId: string) => Promise<PostgresWorkspaceAuthority>,
      origin: string,
      callbackPath: string,
      flows: Flows,
      input: unknown,
    ) {
      const { query } = upstreamOAuthCompleteSchema.parse(input)
      const params = new URLSearchParams(query)
      const state = params.get('state')
      if (!state || !/^[A-Za-z0-9_-]{43}$/.test(state) || !flows.size) {
        throw authorizationFailed()
      }

      const { row, saved, prepared, codeVerifier, authority } = await coordinator.run(() =>
        storage.transaction(async (db) => {
          const [attempt] = await db
            .select({ row: upstreamOauthAttempt, workspaceId: connection.workspaceId })
            .from(upstreamOauthAttempt)
            .innerJoin(connection, eq(connection.id, upstreamOauthAttempt.connectionId))
            .where(eq(upstreamOauthAttempt.stateDigest, digest(state)))
          if (!attempt?.workspaceId) {
            throw authorizationFailed()
          }
          const { row, workspaceId } = attempt
          assertAttemptFlow(row, flows, 'pending')
          const authority = await authorize(workspaceId)
          const saved = await currentAttempt(db, authority, row, flows, 'pending')
          const { prepared, codeVerifier } = pendingPayload.parse(
            secrets.decrypt(`attempt:${row.id}`, postgresGrantBinding(saved), row.encrypted),
          )
          const names = new Set([
            'state',
            'code',
            'iss',
            'error',
            'error_description',
            'error_uri',
            ...prepared.setup.ignoredCallbackParameters,
          ])
          if (
            prepared.origin !== origin ||
            prepared.callback !== `${origin}${callbackPath}` ||
            [...params].some(
              ([name, value]) =>
                !names.has(name) || params.getAll(name).length !== 1 || value.length > 4096,
            ) ||
            params.has('error') === !!params.get('code')
          ) {
            throw authorizationFailed()
          }
          validateAuthorizationResponseIssuer({
            iss: params.get('iss') ?? undefined,
            expectedIssuer: prepared.setup.issuer,
            issParameterSupported:
              prepared.metadata.authorization_response_iss_parameter_supported === true,
          })
          await db
            .update(upstreamOauthAttempt)
            .set({ status: 'consumed', encrypted: '' })
            .where(eq(upstreamOauthAttempt.id, row.id))

          return { row, saved, prepared, codeVerifier, authority }
        }),
      )

      const code = params.get('code')
      if (!code) {
        throw authorizationFailed()
      }
      const signal = budget()
      const [error, grant] = await tryCatch(async () => {
        let providerIdentity: Grant['providerIdentity']
        const tokens = await exchangeAuthorization(prepared.setup.issuer, {
          metadata: prepared.metadata,
          clientInformation: prepared.client,
          authorizationCode: code,
          ...(params.has('iss') ? { iss: params.get('iss') ?? '' } : {}),
          codeVerifier,
          redirectUri: prepared.callback,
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
            (identity) => {
              providerIdentity = identity
            },
            (start) =>
              dispatchUnderConsumerAuthority(
                coordinator,
                async () => {
                  await storage.transaction(async (db) => {
                    await currentAttempt(
                      db,
                      authority,
                      await attemptById(db, row.id),
                      flows,
                      'consumed',
                    )
                  })
                },
                start,
              ),
          ),
        })

        return {
          ...checkedGrant(prepared, { ...tokens, issuer: prepared.setup.issuer }),
          providerIdentity,
        }
      })
      if (error) {
        throw authorizationFailed()
      }

      return coordinator.run(() =>
        storage.transaction(async (db) => {
          await currentAttempt(db, authority, await attemptById(db, row.id), flows, 'consumed')
          await db
            .update(upstreamOauthAttempt)
            .set({
              status: 'staged',
              encrypted: secrets.encrypt(`staged:${row.id}`, postgresGrantBinding(saved), grant),
            })
            .where(eq(upstreamOauthAttempt.id, row.id))

          return {
            attemptId: row.id,
            connectionId: row.connectionId,
            workspaceId: authority.workspaceId,
          }
        }),
      )
    },
    preview(authority: PostgresWorkspaceAuthority, id: string, attemptId: string, flows: Flows) {
      return storage.transaction(async (db) => {
        const row = await attemptById(db, attemptId)
        const saved = await currentAttempt(db, authority, row, flows, 'staged')
        if (id !== saved.id) {
          throw authorizationFailed()
        }
        const grant = grantSchema.parse(
          secrets.decrypt(`staged:${row.id}`, postgresGrantBinding(saved), row.encrypted),
        )

        return preview(row, saved, grant)
      })
    },
    confirm(authority: PostgresWorkspaceAuthority, flows: Flows, input: unknown) {
      const { id, revision, attemptId } = upstreamOAuthConfirmSchema.parse(input)
      return coordinator.run(() =>
        storage.transaction(async (db) => {
          const row = await attemptById(db, attemptId)
          const saved = await currentAttempt(db, authority, row, flows, 'staged')
          if (id !== saved.id || revision !== saved.revision) {
            throw authorizationFailed()
          }
          const grant = grantSchema.parse(
            secrets.decrypt(`staged:${row.id}`, postgresGrantBinding(saved), row.encrypted),
          )
          const approval = preview(row, saved, grant)
          if (
            approval.requiredScopesMissing ||
            approval.unexpectedScopes ||
            (grant.expiresAt !== null && grant.expiresAt <= Date.now())
          ) {
            throw authorizationFailed()
          }
          const member = await requireWorkspaceAccess(
            storage,
            authority.workspaceId,
            authority.userId,
            'manage',
          )
          const generation = saved.credentialGeneration + 1
          const provenance =
            member &&
            bindWorkspaceCredentialProvenance(
              saved,
              null,
              generation,
              {
                issuer: grant.prepared.setup.issuer,
                ...(grant.providerIdentity?.resource && {
                  resource: grant.providerIdentity.resource,
                }),
                ...(grant.providerIdentity?.subject && { subject: grant.providerIdentity.subject }),
              },
              member.memberId,
              authority.userId,
            )
          await db
            .update(connection)
            .set({
              encryptedCredential: credentials.encrypt(
                { ...saved, credentialGeneration: generation },
                grant,
              ),
              credentialGeneration: generation,
              credentialRevision: saved.credentialRevision + 1,
              credentialStatus: 'ready',
              oauthRefreshPending: false,
              workspaceCredentialPaused: false,
              workspaceCredentialProvenance: provenance,
              revision: revision + 1,
              targetRevision: saved.targetRevision + 1,
            })
            .where(eq(connection.id, id))
          await db.delete(upstreamOauthAttempt).where(eq(upstreamOauthAttempt.connectionId, id))
          await installObservation(db, id, [])
          await setPostgresConnectionRepair(db, id, 'consent-required', 'repaired')

          return { connectionId: id, revision: revision + 1, applied: true as const }
        }),
      )
    },
    cancel(authority: PostgresWorkspaceAuthority, flows: Flows, input: unknown) {
      const { id, attemptId } = upstreamOAuthCancelSchema.parse(input)
      return coordinator.run(() =>
        storage.transaction(async (db) => {
          const row = await attemptById(db, attemptId)
          const saved = await currentAttempt(db, authority, row, flows, 'staged')
          if (id !== saved.id) {
            throw authorizationFailed()
          }
          await db.delete(upstreamOauthAttempt).where(eq(upstreamOauthAttempt.id, row.id))

          return { cancelled: true as const }
        }),
      )
    },
    disconnect(authority: PostgresWorkspaceAuthority, input: unknown) {
      const { id, revision } = upstreamOAuthStartSchema.parse(input)
      return coordinator.run(() =>
        storage.transaction(async (db) => {
          const saved = await selected(db, authority, id)
          if (saved.credentialType !== 'oauth' || revision !== saved.revision) {
            throw authorizationFailed()
          }
          await db
            .update(connection)
            .set({
              encryptedCredential: null,
              workspaceCredentialProvenance: null,
              credentialStatus: 'reauth-required',
              oauthRefreshPending: false,
              revision: revision + 1,
              credentialGeneration: saved.credentialGeneration + 1,
              credentialRevision: saved.credentialRevision + 1,
              targetRevision: saved.targetRevision + 1,
            })
            .where(eq(connection.id, id))
          await db.delete(upstreamOauthAttempt).where(eq(upstreamOauthAttempt.connectionId, id))
          await installObservation(db, id, [])

          return {
            revision: revision + 1,
            disconnected: true as const,
            remoteRevocation: 'not-requested' as const,
          }
        }),
      )
    },
  }
}
