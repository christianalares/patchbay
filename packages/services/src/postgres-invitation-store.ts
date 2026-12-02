import { and, eq, gt, lte } from 'drizzle-orm'
import { grantSelections } from './connection-grant-policy.js'
import { observedTools } from './postgres-connection-state.js'
import type { PostgresDatabase } from './postgres-database.js'
import { postgresWorkspaceReviewed } from './postgres-recovery-state.js'
import {
  collaborativeAccount,
  collaborativeInvitation,
  collaborativeMember,
  collaborativeOrganization,
  connection,
  memberConnectionGrant,
  workspace,
  workspaceInvitationConsent,
} from './postgres-schema.js'
import type { InvitationStore } from './sqlite-invitation-store.js'

export function postgresInvitationStore(storage: PostgresDatabase) {
  return {
    async selection(workspaceId, grant) {
      const db = storage.current()
      const [target] = await db
        .select({ id: connection.id })
        .from(connection)
        .where(and(eq(connection.id, grant.connectionId), eq(connection.workspaceId, workspaceId)))
      if (!target) {
        return null
      }
      const tools =
        grant.mode === 'selected' && grant.changes.length
          ? await observedTools(db, grant.connectionId)
          : []
      return grantSelections(grant, tools)
    },
    async pending(id) {
      const db = storage.current()
      const [pending] = await db
        .select({
          invitation: collaborativeInvitation,
          workspaceId: workspace.id,
          workspaceName: collaborativeOrganization.name,
          inviterRole: collaborativeMember.role,
        })
        .from(collaborativeInvitation)
        .innerJoin(workspace, eq(workspace.organizationId, collaborativeInvitation.organizationId))
        .innerJoin(
          collaborativeOrganization,
          eq(collaborativeOrganization.id, collaborativeInvitation.organizationId),
        )
        .innerJoin(
          collaborativeMember,
          and(
            eq(collaborativeMember.organizationId, collaborativeInvitation.organizationId),
            eq(collaborativeMember.userId, collaborativeInvitation.inviterId),
          ),
        )
        .where(
          and(
            eq(collaborativeInvitation.id, id),
            eq(collaborativeInvitation.status, 'pending'),
            gt(collaborativeInvitation.expiresAt, new Date()),
            postgresWorkspaceReviewed(workspace.id),
          ),
        )

      if (!pending) {
        return null
      }
      return pending
    },
    async consent(invitationId, sessionId, userId) {
      const db = storage.current()

      const [row] = await db
        .select({ consent: workspaceInvitationConsent })
        .from(workspaceInvitationConsent)
        .innerJoin(
          collaborativeAccount,
          and(
            eq(collaborativeAccount.providerId, 'github'),
            eq(collaborativeAccount.accountId, workspaceInvitationConsent.githubAccountId),
            eq(collaborativeAccount.userId, userId),
          ),
        )
        .where(
          and(
            eq(workspaceInvitationConsent.sessionId, sessionId),
            eq(workspaceInvitationConsent.invitationId, invitationId),
          ),
        )

      return row?.consent
    },
    async personalId(userId) {
      const db = storage.current()
      const [personal] = await db
        .select({ id: workspace.id })
        .from(workspace)
        .where(eq(workspace.personalOwnerId, userId))
      return personal?.id
    },
    async actor(workspaceId, userId) {
      const db = storage.current()
      const [actor] = await db
        .select({
          organizationId: collaborativeMember.organizationId,
          role: collaborativeMember.role,
        })
        .from(workspace)
        .innerJoin(
          collaborativeMember,
          and(
            eq(collaborativeMember.organizationId, workspace.organizationId),
            eq(collaborativeMember.userId, userId),
          ),
        )
        .where(and(eq(workspace.id, workspaceId), postgresWorkspaceReviewed(workspace.id)))

      if (!actor) {
        return null
      }

      return actor
    },
    async insertInvitation(record) {
      const db = storage.current()
      await db.insert(collaborativeInvitation).values(record)
    },
    async saveConsent(record) {
      const db = storage.current()
      await db
        .delete(workspaceInvitationConsent)
        .where(lte(workspaceInvitationConsent.expiresAt, new Date()))
      await db.insert(workspaceInvitationConsent).values(record)
    },
    async existingMember(organizationId, userId) {
      const db = storage.current()
      const [member] = await db
        .select({ id: collaborativeMember.id })
        .from(collaborativeMember)
        .where(
          and(
            eq(collaborativeMember.organizationId, organizationId),
            eq(collaborativeMember.userId, userId),
          ),
        )
      return member
    },
    async insertMember(record) {
      const db = storage.current()
      await db.insert(collaborativeMember).values(record)
    },
    async insertGrant(record) {
      const db = storage.current()
      await db.insert(memberConnectionGrant).values(record)
    },
    async markAccepted(id) {
      const db = storage.current()
      await db
        .update(collaborativeInvitation)
        .set({ status: 'accepted' })
        .where(eq(collaborativeInvitation.id, id))
    },
    async clearConsent(sessionId) {
      const db = storage.current()
      await db
        .delete(workspaceInvitationConsent)
        .where(eq(workspaceInvitationConsent.sessionId, sessionId))
    },
  } satisfies InvitationStore
}
