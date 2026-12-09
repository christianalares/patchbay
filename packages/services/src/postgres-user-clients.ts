import { randomUUID } from 'node:crypto'
import {
  clientConsentToolChoicesSchema,
  clientGrantEditorSchema,
  clientSkillAccessSchema,
  clientWorkspaceAccessSchema,
  clientWorkspaceLimitSchema,
  personalClientRenameSchema,
  personalClientRevokeSchema,
  personalClientTargetSchema,
  personalWorkspaceName,
  workspaceIdSchema,
} from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import { and, eq, gt, inArray, isNotNull, isNull, lt, notInArray, or, sql } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import type { BackupFence } from './backup-fence.js'
import { bundledWorkspaceProviderId } from './catalog-seed.js'
import {
  type ClientConnectionGrants,
  clientGrantEditor,
  consentConnections,
  eligibleClientGrantTool,
  parseClientGrantChange,
  parseClientGrantRemoval,
  removeClientConnectionGrant,
  selectedClientConnectionGrants,
  updateClientConnectionGrant,
} from './client-connection-grants.js'
import type { createConsumerCoordinator } from './consumer-coordinator.js'
import { expiredClientRegistrations } from './consumer-records.js'
import { consumerSecrets } from './consumer-secrets.js'
import {
  assertActiveSession,
  githubPersonalWorkspace,
  requireWorkspaceAccess,
  sharedWorkspaces,
} from './postgres-auth.js'
import { postgresConsumerRecords } from './postgres-consumer-records.js'
import type { PostgresDatabase } from './postgres-database.js'
import { currentMemberGrants } from './postgres-member-grants.js'
import { postgresUnrepairedConnectionIds } from './postgres-recovery-state.js'
import {
  collaborativeOrganization,
  connection,
  connectionTool,
  consumerAttempt,
  userClientAuthorization,
  userClientWorkspaceAccess,
  workspace,
} from './postgres-schema.js'
import { savedSkillAccess, saveSkillAccess } from './postgres-skills.js'
import {
  assertClientManagementWorkspace,
  assertRevokedAuthorization,
  clientAllowsWorkspace,
  clientAuthorizationUnavailable,
  clientGrantedConnectionIds,
  clientWorkspaceLimit,
  editableClientGrants,
  includedByDefault,
  personalAuthorizationSummary,
  scopedWorkspaceAccess,
  type UserClientAuthority,
} from './user-client-authorizations.js'

type SavedAuthorization = typeof userClientAuthorization.$inferSelect
type Binding = SavedAuthorization & { workspaceId: string }
type Authority = Omit<UserClientAuthority, 'assert'> & { assert(): void | Promise<void> }

export async function legacyPostgresUserClientConnections(
  db: NodePgDatabase,
  { userId, workspaceId }: { userId: string; workspaceId: string },
) {
  const personal = await db
    .select({ id: connection.id })
    .from(connection)
    .where(eq(connection.workspaceId, workspaceId))
  const shared = await currentMemberGrants(db, userId)

  return [...personal, ...shared.map(({ grant }) => ({ id: grant.connectionId }))]
}

export async function postgresUserClientSelectsWorkspace(
  db: NodePgDatabase,
  authorization: Pick<Binding, 'id' | 'workspaceId' | 'autoIncludeSharedWorkspaces'>,
  workspaceId: string,
) {
  const [selection] = await db
    .select({ enabled: userClientWorkspaceAccess.enabled })
    .from(userClientWorkspaceAccess)
    .where(
      and(
        eq(userClientWorkspaceAccess.authorizationId, authorization.id),
        eq(userClientWorkspaceAccess.workspaceId, workspaceId),
      ),
    )

  return selection?.enabled ?? includedByDefault(authorization, workspaceId)
}

const grantProvider = {
  adapter: connection.adapter,
  providerName: connection.providerName,
  endpoint: connection.endpoint,
  credentialType: connection.credentialType,
  oauthBinding: connection.oauthBinding,
}

async function availableClientGrantTools(
  db: NodePgDatabase,
  userId: string,
  personalId: string,
  filter: { selectedIds?: string[]; connectionId?: string; workspaceIds?: string[] | null } = {},
) {
  const memberGrants = currentMemberGrants(db, userId).as('current_member_grant')
  const selection = sql`(${memberGrants.grant.selections}->${connectionTool.id})`
  const rows = await db
    .select({
      connectionId: connection.id,
      connectionName: connection.name,
      workspaceId: workspace.id,
      workspaceName: collaborativeOrganization.name,
      provider: grantProvider,
      toolId: connectionTool.id,
      toolName: connectionTool.name,
      observationRevision: connectionTool.observationRevision,
      fingerprint: connectionTool.fingerprint,
      ownerClassification: connectionTool.ownerClassification,
      classificationFingerprint: connectionTool.classificationFingerprint,
      classificationObservationRevision: connectionTool.classificationObservationRevision,
      memberId: memberGrants.grant.memberId,
      memberMode: memberGrants.grant.mode,
      selectedFingerprint: sql<string | null>`${selection}->>'selectedFingerprint'`,
      selectedRevision: sql<number | null>`${selection}->>'selectedRevision'`.mapWith(Number),
    })
    .from(connectionTool)
    .innerJoin(connection, eq(connectionTool.connectionId, connection.id))
    .innerJoin(workspace, eq(workspace.id, connection.workspaceId))
    .leftJoin(collaborativeOrganization, eq(collaborativeOrganization.id, workspace.organizationId))
    .leftJoin(memberGrants, eq(memberGrants.grant.connectionId, connection.id))
    .where(
      and(
        or(eq(workspace.id, personalId), isNotNull(memberGrants.grant.connectionId)),
        eq(connection.credentialStatus, 'ready'),
        eq(connection.workspaceCredentialPaused, false),
        notInArray(connection.id, sql`(${postgresUnrepairedConnectionIds()})`),
        eq(connectionTool.available, true),
        isNotNull(connectionTool.definition),
        isNotNull(connectionTool.fingerprint),
        filter.connectionId ? eq(connection.id, filter.connectionId) : undefined,
        filter.workspaceIds
          ? inArray(
              workspace.id,
              sql`(SELECT jsonb_array_elements_text(${JSON.stringify(filter.workspaceIds)}::jsonb))`,
            )
          : undefined,
        filter.selectedIds &&
          inArray(
            connectionTool.id,
            sql`(SELECT jsonb_array_elements_text(${JSON.stringify(filter.selectedIds)}::jsonb))`,
          ),
      ),
    )
    .orderBy(connection.name, connection.id, connectionTool.name)

  return rows.filter(eligibleClientGrantTool)
}

async function clientWorkspaces(db: NodePgDatabase, { personalId, userId }: Authority) {
  return [
    { id: personalId, name: personalWorkspaceName, kind: 'personal' as const },
    ...(await sharedWorkspaces(db, userId)).map(({ id, name }) => ({
      id,
      name,
      kind: 'shared' as const,
    })),
  ]
}

async function clientGrantScopes(db: NodePgDatabase, grantIds: string[]) {
  if (!grantIds.length) {
    return []
  }
  const rows = await db
    .select({ id: connection.id, workspaceId: connection.workspaceId })
    .from(connection)
    .where(
      inArray(
        connection.id,
        sql`(SELECT jsonb_array_elements_text(${JSON.stringify(grantIds)}::jsonb))`,
      ),
    )
  const workspaceByConnection = new Map(rows.map(({ id, workspaceId }) => [id, workspaceId]))

  return grantIds.map((id) => ({ id, workspaceId: workspaceByConnection.get(id) ?? null }))
}

async function pausedClientGrantConnections(
  db: NodePgDatabase,
  { personalId, userId }: Authority,
  connectionIds: string[],
) {
  if (!connectionIds.length) {
    return []
  }
  const memberGrants = currentMemberGrants(db, userId).as('current_member_grant')
  const rows = await db
    .select({
      id: connection.id,
      name: connection.name,
      workspaceId: workspace.id,
      workspaceName: collaborativeOrganization.name,
      provider: grantProvider,
    })
    .from(connection)
    .innerJoin(workspace, eq(workspace.id, connection.workspaceId))
    .leftJoin(collaborativeOrganization, eq(collaborativeOrganization.id, workspace.organizationId))
    .leftJoin(memberGrants, eq(memberGrants.grant.connectionId, connection.id))
    .where(
      and(
        or(eq(workspace.id, personalId), isNotNull(memberGrants.grant.connectionId)),
        inArray(
          connection.id,
          sql`(SELECT jsonb_array_elements_text(${JSON.stringify(connectionIds)}::jsonb))`,
        ),
      ),
    )
    .orderBy(connection.name, connection.id)

  return rows.map(({ provider, ...entry }) => ({
    ...entry,
    bundledProviderId: bundledWorkspaceProviderId(provider) ?? null,
  }))
}

export function createPostgresUserClients(
  storage: PostgresDatabase,
  key: Buffer,
  installationId: string,
  epoch: string,
  coordinator: ReturnType<typeof createConsumerCoordinator>,
  work: BackupFence,
) {
  const secrets = consumerSecrets(key, installationId, epoch)
  let issuer: string | undefined
  let resource: string | undefined
  const records = postgresConsumerRecords(
    storage,
    secrets,
    () => {
      if (!issuer) {
        throw new OperationError('CONSUMER_UNAVAILABLE', 'Configure the consumer issuer first.')
      }

      return `user:${issuer}:${epoch}`
    },
    work.assertWritable,
  )

  function currentResource() {
    if (!resource) {
      throw new OperationError('CONSUMER_UNAVAILABLE', 'Configure the consumer issuer first.')
    }
    return eq(userClientAuthorization.resource, resource)
  }

  function lookup(id: string) {
    return storage.run(async (db) => {
      const [saved] = await db
        .select()
        .from(userClientAuthorization)
        .where(
          and(
            eq(userClientAuthorization.id, id),
            eq(userClientAuthorization.epoch, epoch),
            currentResource(),
          ),
        )
      return saved
    })
  }

  function references(userId?: string) {
    return storage.run((db) =>
      db
        .select()
        .from(userClientAuthorization)
        .where(
          and(
            eq(userClientAuthorization.epoch, epoch),
            currentResource(),
            userId ? eq(userClientAuthorization.userId, userId) : undefined,
          ),
        )
        .orderBy(userClientAuthorization.createdAt),
    )
  }

  function active(saved: SavedAuthorization) {
    return saved.resource === resource && saved.revokedAt === null && saved.expiresAt > Date.now()
  }

  async function binding(id: string): Promise<Binding | undefined> {
    const saved = await lookup(id)
    if (!saved || !active(saved)) {
      return undefined
    }

    const personal = await githubPersonalWorkspace(storage, saved.userId)

    return personal && { ...saved, workspaceId: personal.id }
  }

  async function requireAuthorization(
    authority: Authority,
    { personalId, authorizationId }: Pick<Authority, 'personalId'> & { authorizationId: string },
    find: (id: string) => Promise<SavedAuthorization | undefined>,
  ) {
    assertClientManagementWorkspace(authority, personalId)
    const saved = await find(authorizationId)

    if (saved?.userId !== authority.userId) {
      throw clientAuthorizationUnavailable()
    }

    return saved
  }

  function changeGrant(
    authority: Authority,
    target: { personalId: string; authorizationId: string },
    update: (
      db: NodePgDatabase,
      current: ClientConnectionGrants,
      allowedWorkspaceIds: string[] | null,
    ) => ClientConnectionGrants | Promise<ClientConnectionGrants>,
  ) {
    return coordinator.run(() =>
      storage.transaction(async (db) => {
        await authority.assert()
        const client = await requireAuthorization(authority, target, binding)
        const current = editableClientGrants(client.connectionGrants)
        work.assertWritable()
        const connectionGrants = await update(db, current, client.allowedWorkspaceIds)
        await db
          .update(userClientAuthorization)
          .set({ connectionGrants })
          .where(eq(userClientAuthorization.id, client.id))
      }),
    )
  }

  function revoke(id: string) {
    work.assertWritable()

    return storage.transaction(async (db) => {
      await db
        .update(userClientAuthorization)
        .set({ revokedAt: Date.now() })
        .where(
          and(
            eq(userClientAuthorization.id, id),
            eq(userClientAuthorization.epoch, epoch),
            currentResource(),
            isNull(userClientAuthorization.revokedAt),
          ),
        )
      await records.revoke(id)
      await records.remove('Grant', id)
    })
  }

  return {
    coordinator,
    records,
    binding,
    revoke,
    cookieKey: secrets.cookieKey,
    account(userId: string) {
      return `user:${epoch}:${userId}`
    },
    async availableAccount(accountId: string) {
      const prefix = `user:${epoch}:`
      return (
        accountId.startsWith(prefix) &&
        !!(await githubPersonalWorkspace(storage, accountId.slice(prefix.length)))
      )
    },
    configure(canonicalIssuer: string, canonicalResource: string) {
      if (issuer && (issuer !== canonicalIssuer || resource !== canonicalResource)) {
        throw new OperationError(
          'CONSUMER_UNAVAILABLE',
          'The installation has one canonical human issuer and resource.',
        )
      }
      issuer = canonicalIssuer
      resource = canonicalResource
    },
    async activeClientIds() {
      const saved = await references()
      const bindings = await Promise.all(saved.filter(active).map((item) => binding(item.id)))
      return new Set(bindings.flatMap((item) => (item ? [item.clientId] : [])))
    },
    async pruneRegistrations() {
      work.assertWritable()
      const clients = await records.list('Client')
      const saved = await references()
      const bindings = await Promise.all(saved.filter(active).map((item) => binding(item.id)))
      const activeIds = new Set(bindings.flatMap((item) => (item ? [item.id] : [])))

      for (const id of expiredClientRegistrations(clients, saved, (item) =>
        activeIds.has(item.id),
      )) {
        await records.remove('Client', id)
      }
    },
    reserve(purpose: 'register' | 'authorize' | 'token' | 'revoke', peer: string) {
      work.assertWritable()
      const registration = purpose === 'register'
      const window = registration ? 3600_000 : 60_000

      return storage.transaction(async (db) => {
        const now = Date.now()
        await db.delete(consumerAttempt).where(lt(consumerAttempt.attemptedAt, now - 3600_000))
        const attempts = await db
          .select({ peer: consumerAttempt.peer })
          .from(consumerAttempt)
          .where(
            and(
              eq(consumerAttempt.purpose, purpose),
              gt(consumerAttempt.attemptedAt, now - window),
            ),
          )
        if (
          attempts.length >= (registration ? 200 : 600) ||
          attempts.filter((attempt) => attempt.peer === peer).length >= (registration ? 20 : 120)
        ) {
          throw new OperationError(
            'CONSUMER_RATE_LIMITED',
            `Too many ${purpose} attempts. Retry after ${Math.ceil(window / 1000)} seconds.`,
          )
        }

        await db
          .insert(consumerAttempt)
          .values({ id: randomUUID(), purpose, peer, attemptedAt: now })
      })
    },
    consentConnections(userId: string, sessionId: string) {
      return storage.transaction(async (db) => {
        await assertActiveSession(storage, userId, sessionId)
        const personal = await githubPersonalWorkspace(storage, userId)
        const tools = personal ? await availableClientGrantTools(db, userId, personal.id) : []

        return consentConnections(tools)
      })
    },
    createAuthorization({
      sessionId,
      toolChoices,
      ...consent
    }: Pick<SavedAuthorization, 'id' | 'userId' | 'clientId' | 'resource' | 'label'> & {
      sessionId: string
      toolChoices: unknown
    }) {
      work.assertWritable()
      const choices = clientConsentToolChoicesSchema.parse(toolChoices)

      return storage.transaction(async (db) => {
        await assertActiveSession(storage, consent.userId, sessionId)
        const personal = await githubPersonalWorkspace(storage, consent.userId)

        if (
          consent.resource !== resource ||
          !personal ||
          !(await records.get('Client', consent.clientId))
        ) {
          throw new OperationError('INVALID_ENROLLMENT', 'Start client authorization again.')
        }

        const selectedIds = Object.keys(choices)
        const tools = selectedIds.length
          ? await availableClientGrantTools(db, consent.userId, personal.id, { selectedIds })
          : []
        const connectionGrants = selectedClientConnectionGrants(tools, choices)
        const createdAt = Date.now()
        await db.insert(userClientAuthorization).values({
          ...consent,
          epoch,
          createdAt,
          expiresAt: createdAt + 365 * 86400_000,
          connectionGrants,
          autoIncludeSharedWorkspaces: false,
        })
      })
    },
    authorizations(authority: Authority, input: unknown) {
      return coordinator.run(async () => {
        await authority.assert()
        const { userId, personalId } = authority
        if (workspaceIdSchema.parse(input).id !== personalId) {
          throw new OperationError(
            'UNAUTHORIZED',
            'Your GitHub session changed. Sign in again to see your Clients.',
          )
        }
        if (!resource) {
          throw new OperationError('CONSUMER_UNAVAILABLE', 'Configure the consumer issuer first.')
        }
        const workspaces = await storage.run((db) => clientWorkspaces(db, authority))
        const saved = await references(userId)
        const authorizations = saved.filter(({ dismissedAt }) => dismissedAt === null)
        const grantedIds = clientGrantedConnectionIds(authorizations)
        const scopes = grantedIds.length
          ? await storage.run((db) => {
              const memberGrants = currentMemberGrants(db, userId).as('current_member_grant')

              return db
                .select({ id: connection.id, workspaceId: connection.workspaceId })
                .from(connection)
                .leftJoin(memberGrants, eq(memberGrants.grant.connectionId, connection.id))
                .where(
                  and(
                    inArray(
                      connection.id,
                      sql`(SELECT jsonb_array_elements_text(${JSON.stringify(grantedIds)}::jsonb))`,
                    ),
                    or(
                      eq(connection.workspaceId, personalId),
                      isNotNull(memberGrants.grant.connectionId),
                    ),
                  ),
                )
            })
          : []
        const workspaceByConnection = new Map(
          scopes.map(({ id, workspaceId }) => [id, workspaceId]),
        )
        const items = await Promise.all(
          authorizations.map(async (saved) => {
            const access = await binding(saved.id)
            let workspaceAccess = null
            if (access?.connectionGrants === null) {
              const rows = await storage.run((db) => {
                return db
                  .select({
                    workspaceId: userClientWorkspaceAccess.workspaceId,
                    enabled: userClientWorkspaceAccess.enabled,
                  })
                  .from(userClientWorkspaceAccess)
                  .where(eq(userClientWorkspaceAccess.authorizationId, access.id))
              })
              const selections = new Map(
                rows.map(({ workspaceId, enabled }) => [workspaceId, enabled]),
              )
              workspaceAccess = {
                editable: true,
                autoIncludeSharedWorkspaces: access.autoIncludeSharedWorkspaces,
                workspaces: workspaces.map((entry) => {
                  return {
                    ...entry,
                    enabled: selections.get(entry.id) ?? includedByDefault(access, entry.id),
                  }
                }),
              }
            } else if (access) {
              workspaceAccess = scopedWorkspaceAccess(
                workspaces,
                access.connectionGrants,
                workspaceByConnection,
                access.allowedWorkspaceIds,
              )
            }

            return {
              ...personalAuthorizationSummary(
                saved,
                !!access,
                access ? await records.get('Client', saved.clientId) : undefined,
              ),
              workspaceAccess,
            }
          }),
        )

        return { resource, items }
      })
    },
    logoRegistration(authority: Authority, input: unknown) {
      return coordinator.run(async () => {
        await authority.assert()
        const target = personalClientTargetSchema.parse(input)
        const saved = await requireAuthorization(authority, target, lookup)

        return records.get('Client', saved.clientId)
      })
    },
    grantEditor(authority: Authority, input: unknown) {
      return storage.transaction(async (db) => {
        await authority.assert()
        const target = clientGrantEditorSchema.parse(input)
        const { userId, personalId } = authority

        if ('authorizationId' in target) {
          const client = await requireAuthorization(authority, target, binding)
          const grants = editableClientGrants(client.connectionGrants)
          const ids = Object.keys(grants)
          const tools = await availableClientGrantTools(db, userId, personalId, {
            workspaceIds: client.allowedWorkspaceIds,
          })
          const workspaces = await clientWorkspaces(db, authority)
          const grantScopes = await clientGrantScopes(db, ids)
          const pausedIds = grantScopes.flatMap(({ id, workspaceId }) =>
            workspaceId && !clientAllowsWorkspace(client.allowedWorkspaceIds, workspaceId)
              ? [id]
              : [],
          )
          const paused = await pausedClientGrantConnections(db, authority, pausedIds)

          return {
            ...clientGrantEditor([client], tools, 'client', paused),
            skillsAccess: await savedSkillAccess(db, client.id, personalId),
            workspaceLimit: clientWorkspaceLimit(
              workspaces,
              client.allowedWorkspaceIds,
              grantScopes,
            ),
          }
        }

        assertClientManagementWorkspace(authority, target.personalId)
        const tools = await availableClientGrantTools(db, userId, personalId, target)
        const workspaceId = tools[0]?.workspaceId
        const saved = workspaceId ? await references(userId) : []
        const clients = saved.filter(
          (client) =>
            workspaceId &&
            client.dismissedAt === null &&
            active(client) &&
            clientAllowsWorkspace(client.allowedWorkspaceIds, workspaceId),
        )

        return {
          ...clientGrantEditor(clients, tools, 'connection'),
          workspaceLimit: null,
          skillsAccess: null,
        }
      })
    },
    saveGrant(authority: Authority, input: unknown) {
      const change = parseClientGrantChange(input)

      return changeGrant(authority, change, async (db, current, allowedWorkspaceIds) => {
        const selectedIds = Object.keys(change.additions)
        const tools = selectedIds.length
          ? await availableClientGrantTools(db, authority.userId, authority.personalId, {
              connectionId: change.connectionId,
              selectedIds,
              workspaceIds: allowedWorkspaceIds,
            })
          : []

        return updateClientConnectionGrant(current, change, tools)
      })
    },
    removeGrant(authority: Authority, input: unknown) {
      const target = parseClientGrantRemoval(input)

      return changeGrant(authority, target, (_db, current) =>
        removeClientConnectionGrant(current, target),
      )
    },
    setWorkspaceLimit(authority: Authority, input: unknown) {
      const change = clientWorkspaceLimitSchema.parse(input)
      return coordinator.run(() =>
        storage.transaction(async (db) => {
          await authority.assert()
          const client = await requireAuthorization(authority, change, binding)
          const current = editableClientGrants(client.connectionGrants)
          const ids = Object.keys(current)
          const workspaces = await clientWorkspaces(db, authority)
          const grantScopes = await clientGrantScopes(db, ids)
          const limit = clientWorkspaceLimit(workspaces, client.allowedWorkspaceIds, grantScopes)
          const available = new Set(workspaces.map(({ id }) => id))
          if (
            change.revision !== limit.revision ||
            change.workspaceIds.some((id) => !available.has(id))
          ) {
            throw new OperationError(
              'CLIENT_GRANT_CHANGED',
              'The workspace limit or its grants changed. Refresh access and review your selection.',
            )
          }

          work.assertWritable()
          await db
            .update(userClientAuthorization)
            .set({ allowedWorkspaceIds: change.workspaceIds })
            .where(eq(userClientAuthorization.id, client.id))

          return { saved: true }
        }),
      )
    },
    setSkillAccess(authority: Authority, input: unknown) {
      return coordinator.run(() => {
        return storage.transaction(async (db) => {
          await authority.assert()
          const change = clientSkillAccessSchema.parse(input)
          const client = await requireAuthorization(authority, change, binding)
          work.assertWritable()
          await saveSkillAccess(db, client.id, change.personalId, change.access)
          return { saved: true }
        })
      })
    },
    renameAuthorization(authority: Authority, input: unknown) {
      return coordinator.run(() =>
        storage.transaction(async (db) => {
          await authority.assert()
          const change = personalClientRenameSchema.parse(input)
          const access = await requireAuthorization(authority, change, binding)
          work.assertWritable()
          await db
            .update(userClientAuthorization)
            .set({ label: change.label })
            .where(eq(userClientAuthorization.id, access.id))

          return { saved: true }
        }),
      )
    },
    setWorkspaceAccess(authority: Authority, input: unknown) {
      return coordinator.run(() =>
        storage.transaction(async (db) => {
          await authority.assert()
          const change = clientWorkspaceAccessSchema.parse(input)
          const access = await requireAuthorization(authority, change, binding)
          const { authorizationId, enabled } = change

          if (access.connectionGrants !== null) {
            throw clientAuthorizationUnavailable()
          }

          if (change.kind === 'automatic') {
            if (enabled !== access.autoIncludeSharedWorkspaces) {
              const current = await sharedWorkspaces(db, access.userId)
              const selections = current.map(({ id }) => ({
                authorizationId,
                workspaceId: id,
                enabled: access.autoIncludeSharedWorkspaces,
              }))
              if (selections.length) {
                await db.insert(userClientWorkspaceAccess).values(selections).onConflictDoNothing()
              }
              await db
                .update(userClientAuthorization)
                .set({ autoIncludeSharedWorkspaces: enabled })
                .where(eq(userClientAuthorization.id, authorizationId))
            }
          } else {
            await requireWorkspaceAccess(storage, change.workspaceId, authority.userId, 'read')
            await db
              .insert(userClientWorkspaceAccess)
              .values({ authorizationId, workspaceId: change.workspaceId, enabled })
              .onConflictDoUpdate({
                target: [
                  userClientWorkspaceAccess.authorizationId,
                  userClientWorkspaceAccess.workspaceId,
                ],
                set: { enabled },
              })
          }

          return { saved: true }
        }),
      )
    },
    revokeAuthorization(authority: Authority, input: unknown) {
      return coordinator.run(async () => {
        await authority.assert()
        const { authorizationId } = personalClientRevokeSchema.parse(input)
        const saved = await lookup(authorizationId)

        if (saved?.userId !== authority.userId) {
          throw clientAuthorizationUnavailable()
        }
        await revoke(authorizationId)

        return { revoked: true }
      })
    },
    deleteAuthorization(authority: Authority, input: unknown) {
      return coordinator.run(async () => {
        await authority.assert()
        const target = personalClientTargetSchema.parse(input)
        const saved = await requireAuthorization(authority, target, lookup)
        assertRevokedAuthorization(saved)
        work.assertWritable()
        await storage.run((db) =>
          db
            .update(userClientAuthorization)
            .set({ dismissedAt: Date.now() })
            .where(
              and(
                eq(userClientAuthorization.id, saved.id),
                isNotNull(userClientAuthorization.revokedAt),
                isNull(userClientAuthorization.dismissedAt),
              ),
            ),
        )

        return { deleted: true }
      })
    },
  }
}

export type PostgresUserClients = ReturnType<typeof createPostgresUserClients>
