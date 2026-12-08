import type { workspaceInvitationGrantsSchema } from '@patchbay/contracts'
import { and, desc, eq, gt, isNull, lte } from 'drizzle-orm'
import { grantSelections } from './connection-grant-policy.js'
import { observedTools } from './postgres-connection-state.js'
import type { PostgresDatabase } from './postgres-database.js'
import { postgresWorkspaceReviewed } from './postgres-recovery-state.js'
import {
  accountInvitation,
  collaborativeAccount,
  collaborativeInvitation,
  collaborativeMember,
  collaborativeOrganization,
  connection,
  memberConnectionGrant,
  workspace,
  workspaceInvitationConsent,
} from './postgres-schema.js'
export type InvitationConsent = typeof workspaceInvitationConsent.$inferSelect
export type InvitationMatch = Omit<InvitationConsent, 'id' | 'sessionId'>
export type InvitationGrant = (typeof workspaceInvitationGrantsSchema._output)[number]

export function postgresInvitationStore(storage: PostgresDatabase) {
  return {
    async insert(record: typeof accountInvitation.$inferInsert) {
      const db = storage.current()
      await db.insert(accountInvitation).values(record)
    },
    async accountById(id: string) {
      const db = storage.current()
      const [row] = await db.select().from(accountInvitation).where(eq(accountInvitation.id, id))
      return row
    },
    async listAccounts() {
      const db = storage.current()
      return db
        .select()
        .from(accountInvitation)
        .orderBy(desc(accountInvitation.createdAt), desc(accountInvitation.id))
    },
    async redeemAccount(id: string, now: Date) {
      const db = storage.current()
      const [redeemed] = await db
        .update(accountInvitation)
        .set({ usedAt: now })
        .where(
          and(
            eq(accountInvitation.id, id),
            isNull(accountInvitation.usedAt),
            isNull(accountInvitation.revokedAt),
            gt(accountInvitation.expiresAt, now),
          ),
        )
        .returning({ id: accountInvitation.id })
      return Boolean(redeemed)
    },
    async revokeAccount(id: string, now: Date) {
      const db = storage.current()
      await db.update(accountInvitation).set({ revokedAt: now }).where(eq(accountInvitation.id, id))
    },
    async deleteAccount(id: string) {
      const db = storage.current()
      await db.delete(accountInvitation).where(eq(accountInvitation.id, id))
    },
    async listWorkspace(organizationId: string, inviterId?: string, id?: string) {
      const db = storage.current()
      return db
        .select({
          id: collaborativeInvitation.id,
          email: collaborativeInvitation.email,
          createdAt: collaborativeInvitation.createdAt,
          expiresAt: collaborativeInvitation.expiresAt,
          usedAt: collaborativeInvitation.usedAt,
          status: collaborativeInvitation.status,
          inviterId: collaborativeInvitation.inviterId,
          role: collaborativeInvitation.role,
        })
        .from(collaborativeInvitation)
        .where(
          and(
            eq(collaborativeInvitation.organizationId, organizationId),
            inviterId ? eq(collaborativeInvitation.inviterId, inviterId) : undefined,
            id ? eq(collaborativeInvitation.id, id) : undefined,
          ),
        )
        .orderBy(desc(collaborativeInvitation.createdAt), desc(collaborativeInvitation.id))
    },
    async revokeWorkspace(id: string) {
      const db = storage.current()
      await db
        .update(collaborativeInvitation)
        .set({ status: 'canceled' })
        .where(eq(collaborativeInvitation.id, id))
    },
    async deleteWorkspace(id: string) {
      const db = storage.current()
      await db.delete(collaborativeInvitation).where(eq(collaborativeInvitation.id, id))
    },
    async selection(workspaceId: string, grant: InvitationGrant) {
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
    async pending(id: string) {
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

      return pending ?? null
    },
    async consent(invitationId: string, sessionId: string, userId: string) {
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
    async personalId(userId: string) {
      const db = storage.current()
      const [personal] = await db
        .select({ id: workspace.id })
        .from(workspace)
        .where(eq(workspace.personalOwnerId, userId))
      return personal?.id
    },
    async actor(workspaceId: string, userId: string) {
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

      return actor ?? null
    },
    async insertInvitation(record: typeof collaborativeInvitation.$inferInsert) {
      const db = storage.current()
      await db.insert(collaborativeInvitation).values(record)
    },
    async saveConsent(record: InvitationConsent) {
      const db = storage.current()
      await db
        .delete(workspaceInvitationConsent)
        .where(lte(workspaceInvitationConsent.expiresAt, new Date()))
      await db.insert(workspaceInvitationConsent).values(record)
    },
    async existingMember(organizationId: string, userId: string) {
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
    async insertMember(record: typeof collaborativeMember.$inferInsert) {
      const db = storage.current()
      await db.insert(collaborativeMember).values(record)
    },
    async insertGrant(record: typeof memberConnectionGrant.$inferInsert) {
      const db = storage.current()
      await db.insert(memberConnectionGrant).values(record)
    },
    async markAccepted(id: string) {
      const db = storage.current()
      await db
        .update(collaborativeInvitation)
        .set({ status: 'accepted', usedAt: new Date() })
        .where(eq(collaborativeInvitation.id, id))
    },
    async clearConsent(sessionId: string) {
      const db = storage.current()
      await db
        .delete(workspaceInvitationConsent)
        .where(eq(workspaceInvitationConsent.sessionId, sessionId))
    },
  }
}

export type InvitationStore = ReturnType<typeof postgresInvitationStore>
