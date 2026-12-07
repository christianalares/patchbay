import { randomUUID } from 'node:crypto'
import { drizzleAdapter } from '@better-auth/drizzle-adapter'
import {
  suggestShortcutPrefix,
  workspaceCreateSchema,
  workspaceIdSchema,
  workspaceMemberRemovalSchema,
} from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import type { BetterAuthOptions, DBAdapter, DBTransactionAdapter } from 'better-auth'
import { and, asc, eq, gt, inArray, or } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { createAccountInvitations } from './account-invitations.js'
import type { CollaborativeAuthentication } from './collaborative-auth.js'
import {
  assertWorkspaceRole,
  canRemoveWorkspaceMember,
  personalWorkspaceSummary,
  workspaceUnavailable,
} from './collaborative-workspaces.js'
import type { WorkspaceConnectionAuthority } from './connection-authority.js'
import type { createConsumerCoordinator } from './consumer-coordinator.js'
import {
  authHeaders,
  createGitHubAuthentication,
  type GitHubAuthenticationConfig,
} from './github-authentication.js'
import type { OperatorSetup } from './operator-setup.js'
import { pauseUnownedSharedConnections } from './postgres-connection-state.js'
import type { PostgresDatabase } from './postgres-database.js'
import { postgresInvitationStore } from './postgres-invitation-store.js'
import { postgresWorkspaceReviewed } from './postgres-recovery-state.js'
import {
  collaborativeAccount,
  collaborativeInvitation,
  collaborativeMember,
  collaborativeOrganization,
  collaborativeSession,
  collaborativeUser,
  collaborativeVerification,
  connection,
  upstreamOauthAttempt,
  workspace,
  workspaceInvitationConsent,
} from './postgres-schema.js'
import { serializeAuthAdapter } from './serialize-auth-adapter.js'
import { bindWorkspaceInvitations, createWorkspaceInvitations } from './workspace-invitations.js'

export function createPostgresAuthentication(
  storage: PostgresDatabase,
  key: Buffer,
  installationId: string,
  authorityEpoch: string,
  setup: OperatorSetup,
  config: GitHubAuthenticationConfig,
  coordinator: ReturnType<typeof createConsumerCoordinator>,
) {
  function adapt(db: NodePgDatabase, options: BetterAuthOptions) {
    return drizzleAdapter(db, {
      provider: 'pg',
      schema: {
        user: collaborativeUser,
        account: collaborativeAccount,
        session: collaborativeSession,
        organization: collaborativeOrganization,
        invitation: collaborativeInvitation,
        member: collaborativeMember,
        verification: collaborativeVerification,
      },
    })(options)
  }

  function adapter(options: BetterAuthOptions): DBAdapter {
    const base = adapt(storage.db, options)
    return {
      ...serializeAuthAdapter(
        base,
        (operation) => storage.run(operation),
        () => adapt(storage.current(), options),
      ),
      transaction<T>(callback: (tx: DBTransactionAdapter) => Promise<T>) {
        // Bind Better Auth and the Personal Workspace hook to the same transaction.
        return storage.transaction((tx) => callback(adapt(tx, options)))
      },
    }
  }

  function personalWorkspace(userId: string) {
    return storage.run(async (db) => {
      const [personal] = await db
        .select({ id: workspace.id })
        .from(workspace)
        .where(eq(workspace.personalOwnerId, userId))

      return personal
    })
  }

  const invitationStore = postgresInvitationStore(storage)
  const invitations = createWorkspaceInvitations(invitationStore, {
    serialize: (operation) => storage.transaction(async () => operation()),
    transaction: (operation) => storage.transaction(operation),
  })
  const accountInvitations = createAccountInvitations(invitationStore)
  const { identity, requireSession, browserSession, auth } = createGitHubAuthentication(
    key,
    installationId,
    authorityEpoch,
    setup,
    {
      adapter,
      serialize: (operation) => Promise.resolve().then(operation),
      transaction: (operation) => storage.transaction(() => operation()),
      registeredGitHubUser(accountId) {
        return storage.run(async (db) => {
          const [registered] = await db
            .select({
              userId: collaborativeUser.id,
              email: collaborativeUser.email,
              emailVerified: collaborativeUser.emailVerified,
            })
            .from(collaborativeAccount)
            .innerJoin(collaborativeUser, eq(collaborativeAccount.userId, collaborativeUser.id))
            .where(
              and(
                eq(collaborativeAccount.providerId, 'github'),
                eq(collaborativeAccount.accountId, accountId),
              ),
            )

          return registered
        })
      },
      async createPersonalWorkspace(id, userId) {
        await storage.requireTransaction().insert(workspace).values({ id, personalOwnerId: userId })
      },
      personalWorkspace,
    },
    config,
    { invitations, accountInvitations },
  )

  async function clientSession(headers: Headers) {
    const proof = await browserSession(headers)
    const personal = proof && (await githubPersonalWorkspace(storage, proof.user.id))

    return proof && personal
      ? {
          userId: proof.user.id,
          sessionId: proof.session.id,
          githubLogin: proof.user.name,
          personalId: personal.id,
        }
      : null
  }

  async function clientAuthority(headers: Headers) {
    const proof = await clientSession(headers)

    if (!proof) {
      throw signInRequired()
    }

    return {
      userId: proof.userId,
      personalId: proof.personalId,
      async assert() {
        await assertActiveSession(storage, proof.userId, proof.sessionId)
        if ((await githubPersonalWorkspace(storage, proof.userId))?.id !== proof.personalId) {
          throw signInRequired()
        }
      },
    }
  }

  async function connectionAuthority(
    id: string,
    headers: Headers,
    expectedPersonalId?: string,
  ): Promise<PostgresWorkspaceAuthority> {
    const proof = await requireSession(headers)
    const userId = proof.user.id
    const sessionId = proof.session.id
    const member = await requireWorkspaceAccess(storage, id, userId, 'read')

    return {
      workspaceId: id,
      userId,
      sessionId,
      epoch: authorityEpoch,
      async assertWorkspace(access) {
        await assertActiveSession(storage, userId, sessionId)
        if (
          expectedPersonalId !== undefined &&
          (await personalWorkspace(userId))?.id !== expectedPersonalId
        ) {
          throw workspaceUnavailable()
        }

        const current = await requireWorkspaceAccess(storage, id, userId, access)
        if (current?.memberId !== member?.memberId) {
          throw workspaceUnavailable()
        }
      },
    }
  }

  const workspaces: Pick<
    CollaborativeAuthentication['workspaces'],
    'list' | 'inspect' | 'create' | 'members' | 'removeMember'
  > = {
    async members(id, headers, expectedPersonalId) {
      if (!workspaceIdSchema.safeParse({ id }).success) {
        throw workspaceUnavailable()
      }
      const { user } = await requireSession(headers)
      return storage.transaction(async (db) => {
        const personal = await personalWorkspace(user.id)
        if (!personal || (expectedPersonalId !== undefined && expectedPersonalId !== personal.id)) {
          throw workspaceUnavailable()
        }

        const shared = await requireWorkspaceAccess(storage, id, user.id, 'read')
        if (!shared) {
          throw workspaceUnavailable()
        }

        const members = await db
          .select({
            id: collaborativeMember.id,
            name: collaborativeUser.name,
            role: collaborativeMember.role,
            joinedAt: collaborativeMember.createdAt,
            userId: collaborativeMember.userId,
          })
          .from(collaborativeMember)
          .innerJoin(collaborativeUser, eq(collaborativeUser.id, collaborativeMember.userId))
          .where(eq(collaborativeMember.organizationId, shared.organizationId))
          .orderBy(asc(collaborativeUser.name), asc(collaborativeMember.id))
        if (!members.length) {
          throw workspaceUnavailable()
        }
        return {
          members: members.map(({ userId, ...member }) => {
            return {
              ...member,
              joinedAt: member.joinedAt.toISOString(),
              canChangeRole: false,
              canRemove: canRemoveWorkspaceMember(shared.role, member.role, userId === user.id),
            }
          }),
        }
      })
    },
    removeMember(input, headers, expectedPersonalId) {
      const parsed = workspaceMemberRemovalSchema.safeParse(input)
      if (!parsed.success) {
        throw workspaceUnavailable()
      }

      const { id, memberId } = parsed.data

      return coordinator.run(() =>
        storage.transaction(async (db) => {
          const { user, session } = await requireSession(headers)
          await assertActiveSession(storage, user.id, session.id)
          const personal = await personalWorkspace(user.id)
          if (
            !personal ||
            (expectedPersonalId !== undefined && expectedPersonalId !== personal.id)
          ) {
            throw workspaceUnavailable()
          }

          const shared = await requireWorkspaceAccess(storage, id, user.id, 'manage')
          if (!shared) {
            throw workspaceUnavailable()
          }

          const [member] = await db
            .select()
            .from(collaborativeMember)
            .where(
              and(
                eq(collaborativeMember.id, memberId),
                eq(collaborativeMember.organizationId, shared.organizationId),
              ),
            )
          if (!member) {
            throw new OperationError(
              'WORKSPACE_MEMBER_UNAVAILABLE',
              'Refresh the Workspace to see its current members.',
            )
          }
          if (!canRemoveWorkspaceMember(shared.role, member.role, member.userId === user.id)) {
            throw new OperationError('FORBIDDEN', 'You cannot remove this Workspace Member.')
          }

          const pending = and(
            eq(collaborativeInvitation.organizationId, shared.organizationId),
            eq(collaborativeInvitation.inviterId, member.userId),
            eq(collaborativeInvitation.status, 'pending'),
          )
          await db
            .delete(workspaceInvitationConsent)
            .where(
              inArray(
                workspaceInvitationConsent.invitationId,
                db
                  .select({ id: collaborativeInvitation.id })
                  .from(collaborativeInvitation)
                  .where(pending),
              ),
            )
          await db.update(collaborativeInvitation).set({ status: 'canceled' }).where(pending)
          await db.delete(collaborativeMember).where(eq(collaborativeMember.id, member.id))
          const paused = await pauseUnownedSharedConnections(db, id, shared.organizationId)
          await db
            .delete(upstreamOauthAttempt)
            .where(
              or(
                inArray(upstreamOauthAttempt.connectionId, paused),
                and(
                  eq(upstreamOauthAttempt.userId, member.userId),
                  inArray(
                    upstreamOauthAttempt.connectionId,
                    db
                      .select({ id: connection.id })
                      .from(connection)
                      .where(eq(connection.workspaceId, id)),
                  ),
                ),
              ),
            )

          return { removed: true as const, memberId }
        }),
      )
    },
    async list(headers: Headers) {
      const { user } = await requireSession(headers)
      const personal = await personalWorkspace(user.id)
      if (!personal) {
        throw workspaceUnavailable()
      }

      const shared = await storage.run((db) =>
        sharedWorkspaces(db, user.id).orderBy(collaborativeOrganization.name, workspace.id),
      )

      return {
        personal: personalWorkspaceSummary(personal.id),
        shared: shared.map(({ id, name, role, shortcutPrefix }) => ({
          id,
          name,
          role,
          shortcutPrefix,
        })),
      }
    },
    async inspect(input: unknown, headers: Headers, expectedPersonalId?: string) {
      const requested = workspaceIdSchema.safeParse(input)
      const { user } = await requireSession(headers)
      const personal = await personalWorkspace(user.id)
      if (
        !personal ||
        !requested.success ||
        (expectedPersonalId !== undefined && expectedPersonalId !== personal.id)
      ) {
        throw workspaceUnavailable()
      }

      if (requested.data.id === personal.id) {
        return personalWorkspaceSummary(personal.id)
      }

      const shared = await requireWorkspaceAccess(storage, requested.data.id, user.id, 'read')
      if (!shared) {
        throw workspaceUnavailable()
      }

      return {
        id: shared.id,
        name: shared.name,
        role: shared.role,
        shortcutPrefix: shared.shortcutPrefix,
        kind: 'shared' as const,
      }
    },
    async create(input: unknown, headers: Headers) {
      const parsed = workspaceCreateSchema.safeParse(input)
      if (!parsed.success) {
        throw new OperationError(
          'INPUT_INVALID',
          parsed.error.issues[0]?.message ?? 'Enter Workspace settings.',
        )
      }

      const { name, prefix } = parsed.data

      return coordinator.run(() =>
        storage.transaction(async (db) => {
          const { user, session } = await requireSession(headers)
          await assertActiveSession(storage, user.id, session.id)
          const id = randomUUID()
          const organization = await auth.api.createOrganization({
            headers: authHeaders(headers),
            body: { name, slug: id, keepCurrentActiveOrganization: true },
          })
          const shortcutPrefix = prefix || suggestShortcutPrefix(name)
          await db.insert(workspace).values({ id, organizationId: organization.id, shortcutPrefix })

          return { id, name, shortcutPrefix, kind: 'shared' as const, role: 'owner' as const }
        }),
      )
    },
  }

  return {
    ...identity,
    invitations: bindWorkspaceInvitations(invitations, browserSession),
    workspaces,
    connectionAuthority,
    clientAuthority,
    clientSession,
  }
}

export type PostgresAuthentication = ReturnType<typeof createPostgresAuthentication>
export type PostgresWorkspaceAuthority = Omit<WorkspaceConnectionAuthority, 'assertWorkspace'> & {
  assertWorkspace(access: 'read' | 'manage'): Promise<void>
}

export function sharedWorkspaces(db: NodePgDatabase, userId: string) {
  return db
    .select({
      id: workspace.id,
      name: collaborativeOrganization.name,
      role: collaborativeMember.role,
      shortcutPrefix: workspace.shortcutPrefix,
      memberId: collaborativeMember.id,
      organizationId: collaborativeOrganization.id,
    })
    .from(workspace)
    .innerJoin(
      collaborativeOrganization,
      eq(workspace.organizationId, collaborativeOrganization.id),
    )
    .innerJoin(
      collaborativeMember,
      and(
        eq(collaborativeMember.organizationId, collaborativeOrganization.id),
        eq(collaborativeMember.userId, userId),
        postgresWorkspaceReviewed(workspace.id),
      ),
    )
    .$dynamic()
}

export async function requireWorkspaceAccess(
  storage: PostgresDatabase,
  id: string,
  userId: string,
  access: 'read' | 'manage',
) {
  return storage.run(async (db) => {
    if (!workspaceIdSchema.safeParse({ id }).success) {
      throw workspaceUnavailable()
    }

    const [personal] = await db
      .select({ id: workspace.id })
      .from(workspace)
      .where(and(eq(workspace.id, id), eq(workspace.personalOwnerId, userId)))
    if (personal) {
      return null
    }

    const [shared] = await sharedWorkspaces(db, userId).where(eq(workspace.id, id))
    if (!shared) {
      throw workspaceUnavailable()
    }

    assertWorkspaceRole(shared.role, access)

    return shared
  })
}

export function githubPersonalWorkspace(storage: PostgresDatabase, userId: string) {
  return storage.run(async (db) => {
    const [personal] = await db
      .select({ id: workspace.id })
      .from(workspace)
      .innerJoin(
        collaborativeAccount,
        and(
          eq(collaborativeAccount.userId, workspace.personalOwnerId),
          eq(collaborativeAccount.providerId, 'github'),
        ),
      )
      .where(eq(workspace.personalOwnerId, userId))

    return personal
  })
}

export async function assertActiveSession(
  storage: PostgresDatabase,
  userId: string,
  sessionId: string,
) {
  const [current] = await storage.run((db) =>
    db
      .select({ id: collaborativeSession.id })
      .from(collaborativeSession)
      .where(
        and(
          eq(collaborativeSession.id, sessionId),
          eq(collaborativeSession.userId, userId),
          gt(collaborativeSession.expiresAt, new Date()),
        ),
      ),
  )
  if (!current) {
    throw signInRequired()
  }
}

function signInRequired() {
  return new OperationError('UNAUTHORIZED', 'Sign in with GitHub to continue.')
}
