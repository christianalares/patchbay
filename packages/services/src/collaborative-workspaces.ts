import { randomUUID } from 'node:crypto'
import {
  assignableInvitationRoles,
  personalShortcutPrefix,
  personalWorkspaceName,
  suggestShortcutPrefix,
  workspaceCreateSchema,
  workspaceIdSchema,
  workspaceMemberRemovalSchema,
  workspaceMemberRoleEditRequestSchema,
  workspaceRenameSchema,
  workspaceShortcutPrefixEditSchema,
} from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import { and, asc, eq, inArray } from 'drizzle-orm'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import type { createCollaborativeAuthDatabase } from './collaborative-auth-database.js'
import {
  collaborativeAccount,
  collaborativeInvitation,
  collaborativeMember,
  collaborativeOrganization,
  collaborativeUser,
  workspace,
  workspaceInvitationConsent,
} from './collaborative-schema.js'
import { renameWorkspaceShortcuts } from './connection-shortcut-name.js'
import { restrictedRestoredWorkspaces } from './restore-repairs.js'
import { upstreamOAuthAttempt } from './schema.js'
import { pauseConnectionsWithoutCredentialAuthority } from './shared-connection-credentials.js'

export function githubPersonalWorkspace(db: BetterSQLite3Database, userId: string) {
  const github = db
    .select({ id: collaborativeAccount.id })
    .from(collaborativeAccount)
    .where(
      and(eq(collaborativeAccount.userId, userId), eq(collaborativeAccount.providerId, 'github')),
    )
    .get()

  return github && findPersonalWorkspace(db, userId)
}

export function findPersonalWorkspace(db: BetterSQLite3Database, userId: string) {
  const personal = db
    .select({ id: workspace.id })
    .from(workspace)
    .where(eq(workspace.personalOwnerId, userId))
    .get()

  return personal && personalWorkspaceSummary(personal.id)
}

export function personalWorkspaceSummary(id: string) {
  return {
    id,
    kind: 'personal' as const,
    name: personalWorkspaceName,
    shortcutPrefix: personalShortcutPrefix,
  }
}

function sharedWorkspaces(db: BetterSQLite3Database, userId: string) {
  return db
    .select({
      summary: {
        id: workspace.id,
        name: collaborativeOrganization.name,
        role: collaborativeMember.role,
        shortcutPrefix: workspace.shortcutPrefix,
      },
      organizationId: collaborativeOrganization.id,
      memberId: collaborativeMember.id,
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
      ),
    )
}

export function listSharedWorkspaces(db: BetterSQLite3Database, userId: string) {
  const restricted = restrictedRestoredWorkspaces(db)

  return sharedWorkspaces(db, userId)
    .orderBy(asc(collaborativeOrganization.name), asc(workspace.id))
    .all()
    .filter(({ summary }) => !restricted.has(summary.id))
    .map(({ summary }) => summary)
}

function requireSharedWorkspace(db: BetterSQLite3Database, id: string, userId: string) {
  if (restrictedRestoredWorkspaces(db).has(id)) {
    throw workspaceUnavailable()
  }

  const shared = sharedWorkspaces(db, userId).where(eq(workspace.id, id)).get()

  if (!shared) {
    throw workspaceUnavailable()
  }

  return {
    ...shared,
    summary: { ...shared.summary, kind: 'shared' as const },
  }
}

export function requireWorkspaceAccess(
  db: BetterSQLite3Database,
  id: string,
  userId: string,
  access: 'read' | 'manage',
) {
  if (!workspaceIdSchema.safeParse({ id }).success) {
    throw workspaceUnavailable()
  }

  if (findPersonalWorkspace(db, userId)?.id === id) {
    return null
  }

  const { summary, memberId } = requireSharedWorkspace(db, id, userId)

  assertWorkspaceRole(summary.role, access)

  return memberId
}

export function assertWorkspaceRole(role: string, access: 'read' | 'manage') {
  if (access === 'manage' && role !== 'owner' && role !== 'admin') {
    throw new OperationError(
      'FORBIDDEN',
      "Only Workspace Owners and Admins can manage this Workspace's resources.",
    )
  }
}

export function canRemoveWorkspaceMember(
  actor: typeof collaborativeMember.$inferSelect.role,
  target: typeof collaborativeMember.$inferSelect.role,
  isSelf: boolean,
) {
  return !isSelf && target !== 'owner' && assignableInvitationRoles(actor).includes(target)
}

export function createCollaborativeWorkspaces(
  db: BetterSQLite3Database,
  persistence: ReturnType<typeof createCollaborativeAuthDatabase>,
  identity: {
    requireUser: () => Promise<string>
    createOrganization: (name: string, slug: string) => Promise<{ id: string }>
    renameOrganization: (id: string, name: string) => Promise<{ name: string } | null>
  },
) {
  function manageMembership(id: string, userId: string) {
    const shared = requireSharedWorkspace(db, id, userId)

    if (shared.summary.role === 'member') {
      throw new OperationError('FORBIDDEN', 'Only Workspace Owners and Admins can manage members.')
    }

    return { organizationId: shared.organizationId, role: shared.summary.role }
  }

  function canChangeRole(
    actor: typeof collaborativeMember.$inferSelect.role,
    target: typeof collaborativeMember.$inferSelect.role,
  ) {
    return actor === 'owner' && target !== 'owner'
  }

  function requireMember(organizationId: string, memberId: string) {
    const member = db
      .select()
      .from(collaborativeMember)
      .where(
        and(
          eq(collaborativeMember.id, memberId),
          eq(collaborativeMember.organizationId, organizationId),
        ),
      )
      .get()

    if (!member) {
      throw new OperationError(
        'WORKSPACE_MEMBER_UNAVAILABLE',
        'Refresh the Workspace to see its current members.',
      )
    }

    return member
  }

  return {
    async members(id: string, expectedPersonalId?: string) {
      if (!workspaceIdSchema.safeParse({ id }).success) {
        throw workspaceUnavailable()
      }

      const userId = await identity.requireUser()

      return persistence.serialize(() => {
        if (
          expectedPersonalId !== undefined &&
          findPersonalWorkspace(db, userId)?.id !== expectedPersonalId
        ) {
          throw workspaceUnavailable()
        }

        const {
          organizationId,
          summary: { role },
        } = requireSharedWorkspace(db, id, userId)
        const members = db
          .select({
            id: collaborativeMember.id,
            name: collaborativeUser.name,
            role: collaborativeMember.role,
            joinedAt: collaborativeMember.createdAt,
            userId: collaborativeMember.userId,
          })
          .from(collaborativeMember)
          .innerJoin(collaborativeUser, eq(collaborativeUser.id, collaborativeMember.userId))
          .where(eq(collaborativeMember.organizationId, organizationId))
          .orderBy(asc(collaborativeUser.name), asc(collaborativeMember.id))
          .all()

        return {
          members: members.map(({ userId: memberUserId, ...member }) => {
            return {
              ...member,
              joinedAt: member.joinedAt.toISOString(),
              canChangeRole: canChangeRole(role, member.role),
              canRemove: canRemoveWorkspaceMember(role, member.role, memberUserId === userId),
            }
          }),
        }
      })
    },
    editMemberRole(input: unknown) {
      const { id, memberId, role, observedRole, personalId } =
        workspaceMemberRoleEditRequestSchema.parse(input)

      return persistence.transaction(async () => {
        const userId = await identity.requireUser()
        if (findPersonalWorkspace(db, userId)?.id !== personalId) {
          throw new OperationError(
            'WORKSPACE_SESSION_CHANGED',
            'The signed-in account changed. Reopen this Workspace and try again.',
          )
        }

        const { organizationId, role: actorRole } = manageMembership(id, userId)
        const member = requireMember(organizationId, memberId)

        if (!canChangeRole(actorRole, member.role)) {
          throw new OperationError(
            'FORBIDDEN',
            'Only Workspace Owners can change Member and Admin roles.',
          )
        }

        if (member.role !== observedRole) {
          throw new OperationError(
            'WORKSPACE_MEMBER_ROLE_CHANGED',
            'This role changed. Review the current role and try again.',
          )
        }

        if (member.role !== role) {
          db.update(collaborativeMember)
            .set({ role })
            .where(eq(collaborativeMember.id, memberId))
            .run()
        }

        return { memberId, role }
      })
    },
    removeMember(input: unknown, expectedPersonalId?: string) {
      const parsed = workspaceMemberRemovalSchema.safeParse(input)

      if (!parsed.success) {
        throw workspaceUnavailable()
      }

      const { id, memberId } = parsed.data

      return persistence.transaction(async () => {
        const userId = await identity.requireUser()

        if (
          expectedPersonalId !== undefined &&
          findPersonalWorkspace(db, userId)?.id !== expectedPersonalId
        ) {
          throw workspaceUnavailable()
        }

        const { organizationId, role } = manageMembership(id, userId)
        const member = requireMember(organizationId, memberId)

        if (!canRemoveWorkspaceMember(role, member.role, member.userId === userId)) {
          throw new OperationError('FORBIDDEN', 'You cannot remove this Workspace Member.')
        }

        const pending = and(
          eq(collaborativeInvitation.organizationId, organizationId),
          eq(collaborativeInvitation.inviterId, member.userId),
          eq(collaborativeInvitation.status, 'pending'),
        )
        db.delete(workspaceInvitationConsent)
          .where(
            inArray(
              workspaceInvitationConsent.invitationId,
              db
                .select({ id: collaborativeInvitation.id })
                .from(collaborativeInvitation)
                .where(pending),
            ),
          )
          .run()
        db.update(collaborativeInvitation).set({ status: 'canceled' }).where(pending).run()
        db.delete(upstreamOAuthAttempt)
          .where(
            and(
              eq(upstreamOAuthAttempt.workspaceId, id),
              eq(upstreamOAuthAttempt.ownerId, member.userId),
            ),
          )
          .run()
        db.delete(collaborativeMember).where(eq(collaborativeMember.id, member.id)).run()
        pauseConnectionsWithoutCredentialAuthority(db, id, organizationId)

        return { removed: true as const, memberId }
      })
    },
    async list() {
      const userId = await identity.requireUser()

      return persistence.serialize(() => {
        const personal = findPersonalWorkspace(db, userId)

        if (!personal) {
          throw workspaceUnavailable()
        }

        const shared = listSharedWorkspaces(db, userId)

        return { personal, shared }
      })
    },
    async inspect(input: unknown, expectedPersonalId?: string) {
      const userId = await identity.requireUser()
      const parsed = workspaceIdSchema.safeParse(input)

      if (!parsed.success) {
        throw workspaceUnavailable()
      }

      return persistence.serialize(() => {
        const personal = findPersonalWorkspace(db, userId)

        if (expectedPersonalId !== undefined && personal?.id !== expectedPersonalId) {
          throw workspaceUnavailable()
        }

        return personal?.id === parsed.data.id
          ? personal
          : requireSharedWorkspace(db, parsed.data.id, userId).summary
      })
    },
    async create(input: unknown) {
      return persistence.transaction(async () => {
        const userId = await identity.requireUser()
        const parsed = workspaceCreateSchema.safeParse(input)

        if (!parsed.success) {
          throw new OperationError(
            'INPUT_INVALID',
            parsed.error.issues[0]?.message ?? 'Enter Workspace settings.',
          )
        }

        const { name, prefix } = parsed.data
        const id = randomUUID()
        const organization = await identity.createOrganization(name, id)
        db.insert(workspace)
          .values({
            id,
            organizationId: organization.id,
            shortcutPrefix: prefix || suggestShortcutPrefix(name),
          })
          .run()

        return requireSharedWorkspace(db, id, userId).summary
      })
    },
    async rename(id: string, input: unknown) {
      return persistence.transaction(async () => {
        const userId = await identity.requireUser()

        if (!workspaceIdSchema.safeParse({ id }).success) {
          throw workspaceUnavailable()
        }

        const shared = requireSharedWorkspace(db, id, userId)

        if (shared.summary.role === 'member') {
          throw new OperationError(
            'FORBIDDEN',
            'Only Workspace Owners and Admins can change the name.',
          )
        }

        const name = workspaceName(input)
        const organization = await identity.renameOrganization(shared.organizationId, name)

        if (!organization) {
          throw workspaceUnavailable()
        }

        return {
          ...shared.summary,
          name: organization.name,
        }
      })
    },
    async editShortcutPrefix(input: unknown) {
      const parsed = workspaceShortcutPrefixEditSchema.safeParse(input)

      if (!parsed.success) {
        throw new OperationError(
          'INPUT_INVALID',
          parsed.error.issues[0]?.message ?? 'Enter a Shortcut Prefix.',
        )
      }

      const { id, prefix, observedPrefix } = parsed.data

      return persistence.transaction(async () => {
        const userId = await identity.requireUser()
        const { summary } = requireSharedWorkspace(db, id, userId)

        if (summary.role !== 'owner' && summary.role !== 'admin') {
          throw new OperationError(
            'FORBIDDEN',
            'Only Workspace Owners and Admins can change the Shortcut Prefix.',
          )
        }

        if (summary.shortcutPrefix !== observedPrefix) {
          throw new OperationError(
            'WORKSPACE_SHORTCUT_PREFIX_CHANGED',
            'The saved Shortcut Prefix changed. Reload the Workspace to review the current prefix before saving again.',
          )
        }

        if (summary.shortcutPrefix !== prefix) {
          renameWorkspaceShortcuts(db, id, prefix)
        }

        return { ...summary, shortcutPrefix: prefix }
      })
    },
  }
}

function workspaceName(input: unknown) {
  const parsed = workspaceRenameSchema.omit({ id: true }).safeParse(input)

  if (!parsed.success) {
    throw new OperationError('INPUT_INVALID', 'Enter a Workspace name of 1 to 100 characters.')
  }

  return parsed.data.name
}

export function workspaceUnavailable() {
  return new OperationError('WORKSPACE_UNAVAILABLE', 'Workspace not found.')
}
