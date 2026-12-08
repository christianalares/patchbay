import {
  clientConsentToolChoicesSchema,
  clientGrantEditorSchema,
  clientWorkspaceAccessSchema,
  personalClientRenameSchema,
  personalClientRevokeSchema,
  personalClientTargetSchema,
  personalWorkspaceName,
  workspaceIdSchema,
} from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import { and, eq, inArray, isNotNull, isNull, notInArray, or, sql } from 'drizzle-orm'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import type { BackupFence } from './backup-fence.js'
import {
  type ClientConnectionGrants,
  clientGrantEditor,
  consentConnections,
  eligibleClientGrantTool,
  parseClientGrantChange,
  selectedClientConnectionGrants,
  updateClientConnectionGrant,
} from './client-connection-grants.js'
import type { createCollaborativeAuthDatabase } from './collaborative-auth-database.js'
import {
  collaborativeOrganization,
  userClientAuthorization,
  userClientWorkspaceAccess,
  workspace,
} from './collaborative-schema.js'
import {
  githubPersonalWorkspace,
  listSharedWorkspaces,
  requireWorkspaceAccess,
} from './collaborative-workspaces.js'
import type { createConsumerService } from './consumer.js'
import { consumerRecords, pruneClientRegistrations } from './consumer-records.js'
import { consumerSecrets } from './consumer-secrets.js'
import { currentMemberGrants, memberGrantedConnections } from './member-connection-grants.js'
import { restrictedRestoredWorkspaceIds, unrepairedConnectionIds } from './restore-repairs.js'
import { connection, connectionCatalog, connectionTool } from './schema.js'
import { sharedConnectionsWithCredentialAuthority } from './shared-connection-credentials.js'

export type UserClientAuthority = {
  userId: string
  personalId: string
  assert(): void
}
type ClientConsent = Pick<
  typeof userClientAuthorization.$inferInsert,
  'id' | 'userId' | 'clientId' | 'resource' | 'label'
> & { sessionId: string; toolChoices: unknown }
type SavedAuthorization = typeof userClientAuthorization.$inferSelect
type WorkspaceAccessDefaults = Pick<SavedAuthorization, 'autoIncludeSharedWorkspaces'> & {
  workspaceId: string
}
type ClientWorkspace = { id: string; name: string; kind: 'personal' | 'shared' }

export function includedByDefault(authorization: WorkspaceAccessDefaults, workspaceId: string) {
  return workspaceId === authorization.workspaceId || authorization.autoIncludeSharedWorkspaces
}

export function clientGrantedConnectionIds(
  authorizations: Pick<SavedAuthorization, 'connectionGrants'>[],
) {
  return [
    ...new Set(
      authorizations.flatMap(({ connectionGrants }) => Object.keys(connectionGrants ?? {})),
    ),
  ]
}

export function scopedWorkspaceAccess(
  workspaces: ClientWorkspace[],
  grants: ClientConnectionGrants,
  workspaceByConnection: ReadonlyMap<string, string | null>,
) {
  const granted = new Set(Object.keys(grants).map((id) => workspaceByConnection.get(id)))

  return {
    editable: false,
    autoIncludeSharedWorkspaces: false,
    workspaces: workspaces.map((entry) => ({ ...entry, enabled: granted.has(entry.id) })),
  }
}

export function userClientSelectsWorkspace(
  db: BetterSQLite3Database,
  authorization: Pick<SavedAuthorization, 'id'> & WorkspaceAccessDefaults,
  workspaceId: string | null,
) {
  if (!workspaceId) {
    return false
  }

  const selection = db
    .select({ enabled: userClientWorkspaceAccess.enabled })
    .from(userClientWorkspaceAccess)
    .where(
      and(
        eq(userClientWorkspaceAccess.authorizationId, authorization.id),
        eq(userClientWorkspaceAccess.workspaceId, workspaceId),
      ),
    )
    .get()

  return selection?.enabled ?? includedByDefault(authorization, workspaceId)
}

export function legacyUserClientConnections(
  db: BetterSQLite3Database,
  { userId, workspaceId }: { userId: string; workspaceId: string },
) {
  const personal = db
    .select({ id: connection.id })
    .from(connection)
    .where(eq(connection.workspaceId, workspaceId))
    .all()

  return [...personal, ...memberGrantedConnections(db, userId)]
}

export function assertClientManagementWorkspace(
  authority: UserClientAuthority,
  personalId: string,
) {
  if (personalId !== authority.personalId) {
    throw new OperationError(
      'UNAUTHORIZED',
      'Your GitHub session changed. Sign in again to manage your Clients.',
    )
  }
}

export function clientAuthorizationUnavailable() {
  return new OperationError(
    'CLIENT_AUTHORIZATION_UNAVAILABLE',
    'This Client Authorization is unavailable.',
  )
}

export function editableClientGrants(connectionGrants: ClientConnectionGrants | null) {
  if (connectionGrants === null) {
    throw clientAuthorizationUnavailable()
  }

  return connectionGrants
}

export function personalAuthorizationSummary(
  saved: Pick<SavedAuthorization, 'id' | 'label' | 'createdAt' | 'expiresAt' | 'revokedAt'>,
  active: boolean,
  registration: Record<string, unknown> | undefined,
) {
  const status: 'active' | 'inactive' | 'revoked' =
    saved.revokedAt !== null ? 'revoked' : active ? 'active' : 'inactive'
  const grantTypes = registration?.grant_types
  const accessOnly = Array.isArray(grantTypes) && !grantTypes.includes('refresh_token')

  return {
    id: saved.id,
    label: saved.label,
    status,
    createdAt: new Date(saved.createdAt).toISOString(),
    expiresAt: accessOnly ? null : new Date(saved.expiresAt).toISOString(),
  }
}

export function assertRevokedAuthorization(saved: Pick<SavedAuthorization, 'revokedAt'>) {
  if (saved.revokedAt === null) {
    throw new OperationError(
      'CLIENT_AUTHORIZATION_UNAVAILABLE',
      'Revoke this client before deleting its entry.',
    )
  }
}

export function createUserClientAuthorizations(
  db: BetterSQLite3Database,
  key: Buffer,
  installationId: string,
  epoch: string,
  consumer: ReturnType<typeof createConsumerService>,
  work: BackupFence,
  persistence: ReturnType<typeof createCollaborativeAuthDatabase>,
) {
  const secrets = consumerSecrets(key, installationId, epoch)
  let issuer: string | undefined
  let resource: string | undefined
  function assertWritable() {
    work.assertWritable()
    persistence.assertOutsideOtherTransaction()
  }
  const records = consumerRecords(
    db,
    secrets,
    () => {
      if (!issuer) {
        throw new OperationError('CONSUMER_UNAVAILABLE', 'Configure the consumer issuer first.')
      }

      return `user:${issuer}:${epoch}`
    },
    { assertWritable },
  )

  function account(userId: string) {
    return `user:${epoch}:${userId}`
  }

  function availableAccount(accountId: string) {
    persistence.assertOutsideOtherTransaction()
    const prefix = `user:${epoch}:`

    return (
      accountId.startsWith(prefix) && !!githubPersonalWorkspace(db, accountId.slice(prefix.length))
    )
  }

  function lookup(id: string) {
    return db
      .select()
      .from(userClientAuthorization)
      .where(and(eq(userClientAuthorization.id, id), eq(userClientAuthorization.epoch, epoch)))
      .get()
  }

  function binding(id: string) {
    persistence.assertOutsideOtherTransaction()
    const saved = lookup(id)

    if (
      !saved ||
      saved.resource !== resource ||
      saved.revokedAt !== null ||
      saved.expiresAt <= Date.now()
    ) {
      return undefined
    }

    const workspace = githubPersonalWorkspace(db, saved.userId)

    return workspace ? { ...saved, workspaceId: workspace.id } : undefined
  }

  function availableClientGrantTools(
    userId: string,
    personalId: string,
    filter: { selectedIds?: string[]; connectionId?: string } = {},
  ) {
    const memberGrants = currentMemberGrants(db, userId).as('current_member_grant')
    const selectionPath = sql`'$.' || ${connectionTool.id}`

    const tools = db
      .select({
        connectionId: connection.id,
        connectionName: connection.name,
        workspaceName: collaborativeOrganization.name,
        provider: {
          adapter: connection.adapter,
          providerName: connection.providerName,
          endpoint: connection.endpoint,
          credentialType: connection.credentialType,
          oauthBinding: connection.oauthBinding,
        },
        pinnedBundledProviderId: sql<string | null>`
          CASE WHEN json_extract(${connectionCatalog.snapshot}, '$.origin') = 'bundled'
          THEN json_extract(${connectionCatalog.snapshot}, '$.providerId') END
        `,
        toolId: connectionTool.id,
        toolName: connectionTool.name,
        observationRevision: connectionTool.observationRevision,
        fingerprint: connectionTool.fingerprint,
        ownerClassification: connectionTool.ownerClassification,
        classificationFingerprint: connectionTool.classificationFingerprint,
        classificationObservationRevision: connectionTool.classificationObservationRevision,
        memberId: memberGrants.grant.memberId,
        memberMode: memberGrants.grant.mode,
        selectedFingerprint: sql<
          string | null
        >`json_extract(${memberGrants.grant.selections}, ${selectionPath} || '.selectedFingerprint')`,
        selectedRevision: sql<
          number | null
        >`json_extract(${memberGrants.grant.selections}, ${selectionPath} || '.selectedRevision')`,
      })
      .from(connectionTool)
      .innerJoin(connection, eq(connectionTool.connectionId, connection.id))
      .leftJoin(connectionCatalog, eq(connectionCatalog.connectionId, connection.id))
      .innerJoin(workspace, eq(workspace.id, connection.workspaceId))
      .leftJoin(
        collaborativeOrganization,
        eq(collaborativeOrganization.id, workspace.organizationId),
      )
      .leftJoin(memberGrants, eq(memberGrants.grant.connectionId, connection.id))
      .where(
        and(
          or(eq(workspace.id, personalId), isNotNull(memberGrants.grant.connectionId)),
          eq(connection.credentialStatus, 'ready'),
          eq(connection.workspaceCredentialPaused, false),
          notInArray(workspace.id, sql`(${restrictedRestoredWorkspaceIds()})`),
          notInArray(connection.id, sql`(${unrepairedConnectionIds()})`),
          sql`NOT EXISTS (
            SELECT 1 FROM json_each(${connection.credentialScopes}) AS scope
            WHERE json_extract(scope.value, '$.credentialStatus') IS NOT 'ready'
          )`,
          eq(connectionTool.available, true),
          isNotNull(connectionTool.definition),
          isNotNull(connectionTool.fingerprint),
          filter.connectionId ? eq(connection.id, filter.connectionId) : undefined,
          filter.selectedIds &&
            inArray(
              connectionTool.id,
              sql`(SELECT value FROM json_each(${JSON.stringify(filter.selectedIds)}))`,
            ),
        ),
      )
      .orderBy(connection.name, connection.id, connectionTool.name)
      .all()
      .filter(eligibleClientGrantTool)
    const shared = new Set(
      tools.filter(({ memberMode }) => memberMode).map(({ connectionId }) => connectionId),
    )
    if (!shared.size) {
      return tools
    }

    const ready = sharedConnectionsWithCredentialAuthority(db, [...shared])

    return tools.filter(({ memberMode, connectionId }) => !memberMode || ready.has(connectionId))
  }

  function requireAuthorization(
    authority: UserClientAuthority,
    {
      personalId,
      authorizationId,
    }: Pick<UserClientAuthority, 'personalId'> & {
      authorizationId: string
    },
    find: (id: string) => SavedAuthorization | undefined,
  ) {
    assertClientManagementWorkspace(authority, personalId)
    const saved = find(authorizationId)

    if (saved?.userId !== authority.userId) {
      throw clientAuthorizationUnavailable()
    }

    return saved
  }

  function references() {
    return db
      .select()
      .from(userClientAuthorization)
      .where(eq(userClientAuthorization.epoch, epoch))
      .all()
  }

  function personalAuthorizations(userId: string) {
    return db
      .select()
      .from(userClientAuthorization)
      .where(
        and(
          eq(userClientAuthorization.userId, userId),
          eq(userClientAuthorization.epoch, epoch),
          isNull(userClientAuthorization.dismissedAt),
        ),
      )
      .orderBy(userClientAuthorization.createdAt)
      .all()
  }

  function workspaceAccess(
    active: Pick<SavedAuthorization, 'id'> & WorkspaceAccessDefaults,
    workspaces: ClientWorkspace[],
  ) {
    const selections = db
      .select({
        workspaceId: userClientWorkspaceAccess.workspaceId,
        enabled: userClientWorkspaceAccess.enabled,
      })
      .from(userClientWorkspaceAccess)
      .where(eq(userClientWorkspaceAccess.authorizationId, active.id))
      .all()
    const selected = new Map(selections.map(({ workspaceId, enabled }) => [workspaceId, enabled]))

    return {
      editable: true,
      autoIncludeSharedWorkspaces: active.autoIncludeSharedWorkspaces,
      workspaces: workspaces.map(({ id, name, kind }) => {
        return {
          id,
          name,
          kind,
          enabled: selected.get(id) ?? includedByDefault(active, id),
        }
      }),
    }
  }

  function setAutomaticInclusion(active: SavedAuthorization, enabled: boolean) {
    if (enabled === active.autoIncludeSharedWorkspaces) {
      return
    }

    db.transaction(() => {
      // Freeze the current selection before changing the default for new joins.
      for (const { id } of listSharedWorkspaces(db, active.userId)) {
        db.insert(userClientWorkspaceAccess)
          .values({
            authorizationId: active.id,
            workspaceId: id,
            enabled: active.autoIncludeSharedWorkspaces,
          })
          .onConflictDoNothing()
          .run()
      }
      db.update(userClientAuthorization)
        .set({ autoIncludeSharedWorkspaces: enabled })
        .where(eq(userClientAuthorization.id, active.id))
        .run()
    })
  }

  function revoke(id: string) {
    assertWritable()
    db.transaction(() => {
      db.update(userClientAuthorization)
        .set({ revokedAt: Date.now() })
        .where(
          and(
            eq(userClientAuthorization.id, id),
            eq(userClientAuthorization.epoch, epoch),
            isNull(userClientAuthorization.revokedAt),
          ),
        )
        .run()
      records.revoke(id)
      records.remove('Grant', id)
    })
  }

  return {
    coordinator: consumer.coordinator,
    reserve: consumer.reserve,
    records,
    binding,
    revoke,
    account,
    availableAccount,
    cookieKey: secrets.cookieKey,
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
    activeClientIds() {
      return new Set(
        references()
          .filter((saved) => binding(saved.id))
          .map((saved) => saved.clientId),
      )
    },
    pruneRegistrations() {
      assertWritable()
      pruneClientRegistrations(records, references(), (id) => !!binding(id))
    },
    consentConnections(userId: string, sessionId: string) {
      persistence.assertActiveSession(userId, sessionId)
      const personal = githubPersonalWorkspace(db, userId)

      return consentConnections(personal ? availableClientGrantTools(userId, personal.id) : [])
    },
    createAuthorization({ sessionId, toolChoices, ...consent }: ClientConsent) {
      assertWritable()
      const choices = clientConsentToolChoicesSchema.parse(toolChoices)

      db.transaction(() => {
        persistence.assertActiveSession(consent.userId, sessionId)
        const personal = githubPersonalWorkspace(db, consent.userId)

        if (
          consent.resource !== resource ||
          !personal ||
          !records.get('Client', consent.clientId)
        ) {
          throw new OperationError('INVALID_ENROLLMENT', 'Start client authorization again.')
        }

        const selectedIds = Object.keys(choices)
        const tools = selectedIds.length
          ? availableClientGrantTools(consent.userId, personal.id, { selectedIds })
          : []
        const connectionGrants = selectedClientConnectionGrants(tools, choices)
        const createdAt = Date.now()
        db.insert(userClientAuthorization)
          .values({
            ...consent,
            epoch,
            createdAt,
            expiresAt: createdAt + 365 * 86400_000,
            connectionGrants,
            autoIncludeSharedWorkspaces: false,
          })
          .run()
      })
    },
    authorizations(authority: UserClientAuthority, input: unknown) {
      authority.assert()
      const { userId, personalId } = authority
      const { id } = workspaceIdSchema.parse(input)

      if (id !== personalId) {
        throw new OperationError(
          'UNAUTHORIZED',
          'Your GitHub session changed. Sign in again to see your Clients.',
        )
      }

      if (!resource) {
        throw new OperationError('CONSUMER_UNAVAILABLE', 'Configure the consumer issuer first.')
      }

      const workspaces = [
        {
          id: personalId,
          name: personalWorkspaceName,
          kind: 'personal' as const,
        },
        ...listSharedWorkspaces(db, userId).map(({ id, name }) => {
          return { id, name, kind: 'shared' as const }
        }),
      ]
      const authorizations = personalAuthorizations(userId)
      const grantedIds = clientGrantedConnectionIds(authorizations)
      const memberGrants = currentMemberGrants(db, userId).as('current_member_grant')
      const scopes = grantedIds.length
        ? db
            .select({ id: connection.id, workspaceId: connection.workspaceId })
            .from(connection)
            .leftJoin(memberGrants, eq(memberGrants.grant.connectionId, connection.id))
            .where(
              and(
                inArray(
                  connection.id,
                  sql`(SELECT value FROM json_each(${JSON.stringify(grantedIds)}))`,
                ),
                or(
                  eq(connection.workspaceId, personalId),
                  isNotNull(memberGrants.grant.connectionId),
                ),
              ),
            )
            .all()
        : []
      const workspaceByConnection = new Map(scopes.map(({ id, workspaceId }) => [id, workspaceId]))

      return {
        resource,
        items: authorizations.map((saved) => {
          const active = binding(saved.id)
          let access = null
          if (active) {
            access =
              active.connectionGrants === null
                ? workspaceAccess(active, workspaces)
                : scopedWorkspaceAccess(workspaces, active.connectionGrants, workspaceByConnection)
          }

          return {
            ...personalAuthorizationSummary(
              saved,
              !!active,
              active ? records.get('Client', saved.clientId) : undefined,
            ),
            workspaceAccess: access,
          }
        }),
      }
    },
    logoRegistration(authority: UserClientAuthority, input: unknown) {
      authority.assert()
      const target = personalClientTargetSchema.parse(input)
      const saved = requireAuthorization(authority, target, lookup)

      return records.get('Client', saved.clientId)
    },
    grantEditor(authority: UserClientAuthority, input: unknown) {
      authority.assert()
      const target = clientGrantEditorSchema.parse(input)
      const { userId, personalId } = authority

      if ('authorizationId' in target) {
        const client = requireAuthorization(authority, target, binding)
        editableClientGrants(client.connectionGrants)

        return clientGrantEditor([client], availableClientGrantTools(userId, personalId), 'client')
      }

      assertClientManagementWorkspace(authority, target.personalId)
      const tools = availableClientGrantTools(userId, personalId, target)
      const clients = tools.length
        ? personalAuthorizations(userId).filter(
            ({ resource: savedResource, revokedAt, expiresAt }) => {
              return savedResource === resource && revokedAt === null && expiresAt > Date.now()
            },
          )
        : []

      return clientGrantEditor(clients, tools, 'connection')
    },
    saveGrant(authority: UserClientAuthority, input: unknown) {
      const change = parseClientGrantChange(input)

      return consumer.coordinator.run(() => {
        authority.assert()
        const client = requireAuthorization(authority, change, binding)
        const current = editableClientGrants(client.connectionGrants)
        assertWritable()
        const selectedIds = Object.keys(change.additions)
        const tools = selectedIds.length
          ? availableClientGrantTools(authority.userId, authority.personalId, {
              connectionId: change.connectionId,
              selectedIds,
            })
          : []
        const connectionGrants = updateClientConnectionGrant(current, change, tools)

        db.update(userClientAuthorization)
          .set({ connectionGrants })
          .where(eq(userClientAuthorization.id, client.id))
          .run()
      })
    },
    renameAuthorization(authority: UserClientAuthority, input: unknown) {
      return consumer.coordinator.run(() => {
        authority.assert()
        const change = personalClientRenameSchema.parse(input)
        const active = requireAuthorization(authority, change, binding)
        assertWritable()
        db.update(userClientAuthorization)
          .set({ label: change.label })
          .where(eq(userClientAuthorization.id, active.id))
          .run()

        return { saved: true }
      })
    },
    setWorkspaceAccess(authority: UserClientAuthority, input: unknown) {
      return consumer.coordinator.run(() => {
        authority.assert()
        const change = clientWorkspaceAccessSchema.parse(input)
        const active = requireAuthorization(authority, change, binding)
        const { authorizationId, enabled } = change

        if (active.connectionGrants !== null) {
          throw clientAuthorizationUnavailable()
        }

        assertWritable()

        if (change.kind === 'automatic') {
          setAutomaticInclusion(active, enabled)

          return { saved: true }
        }

        const { workspaceId } = change
        requireWorkspaceAccess(db, workspaceId, authority.userId, 'read')
        db.insert(userClientWorkspaceAccess)
          .values({ authorizationId, workspaceId, enabled })
          .onConflictDoUpdate({
            target: [
              userClientWorkspaceAccess.authorizationId,
              userClientWorkspaceAccess.workspaceId,
            ],
            set: { enabled },
          })
          .run()

        return { saved: true }
      })
    },
    revokeAuthorization(authority: UserClientAuthority, input: unknown) {
      return consumer.coordinator.run(() => {
        authority.assert()
        const { authorizationId } = personalClientRevokeSchema.parse(input)

        if (lookup(authorizationId)?.userId !== authority.userId) {
          throw clientAuthorizationUnavailable()
        }

        revoke(authorizationId)

        return { revoked: true }
      })
    },
    deleteAuthorization(authority: UserClientAuthority, input: unknown) {
      return consumer.coordinator.run(() => {
        authority.assert()
        const target = personalClientTargetSchema.parse(input)
        const saved = requireAuthorization(authority, target, lookup)
        assertRevokedAuthorization(saved)
        assertWritable()
        db.update(userClientAuthorization)
          .set({ dismissedAt: Date.now() })
          .where(
            and(
              eq(userClientAuthorization.id, saved.id),
              isNotNull(userClientAuthorization.revokedAt),
              isNull(userClientAuthorization.dismissedAt),
            ),
          )
          .run()

        return { deleted: true }
      })
    },
  }
}
