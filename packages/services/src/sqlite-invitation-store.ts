import type { workspaceInvitationGrantsSchema } from '@patchbay/contracts'
import { and, desc, eq, gt, isNull, lte } from 'drizzle-orm'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { findPersonalWorkspace } from './collaborative-workspaces.js'
import { resolveConnectionGrantSelections } from './connection-grant-policy.js'
import { restrictedRestoredWorkspaces } from './restore-repairs.js'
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
} from './schema.js'

export type InvitationConsent = typeof workspaceInvitationConsent.$inferSelect
export type InvitationMatch = Omit<InvitationConsent, 'id' | 'sessionId'>
export type InvitationGrant = (typeof workspaceInvitationGrantsSchema._output)[number]

export function sqliteInvitationStore(db: BetterSQLite3Database) {
  return {
    insert(record: typeof accountInvitation.$inferInsert) {
      db.insert(accountInvitation).values(record).run()
    },
    accountById(id: string) {
      return db.select().from(accountInvitation).where(eq(accountInvitation.id, id)).get()
    },
    listAccounts() {
      return db
        .select()
        .from(accountInvitation)
        .orderBy(desc(accountInvitation.createdAt), desc(accountInvitation.id))
        .all()
    },
    redeemAccount(id: string, now: Date) {
      const redeemed = db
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
        .get()
      return Boolean(redeemed)
    },
    revokeAccount(id: string, now: Date) {
      db.update(accountInvitation).set({ revokedAt: now }).where(eq(accountInvitation.id, id)).run()
    },
    deleteAccount(id: string) {
      db.delete(accountInvitation).where(eq(accountInvitation.id, id)).run()
    },
    listWorkspace(organizationId: string, inviterId?: string, id?: string) {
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
        .all()
    },
    revokeWorkspace(id: string) {
      db.update(collaborativeInvitation)
        .set({ status: 'canceled' })
        .where(eq(collaborativeInvitation.id, id))
        .run()
    },
    deleteWorkspace(id: string) {
      db.delete(collaborativeInvitation).where(eq(collaborativeInvitation.id, id)).run()
    },
    selection(workspaceId: string, grant: InvitationGrant) {
      const target = db
        .select({ id: connection.id })
        .from(connection)
        .where(and(eq(connection.id, grant.connectionId), eq(connection.workspaceId, workspaceId)))
        .get()
      return target ? resolveConnectionGrantSelections(db, grant) : null
    },
    pending(id: string) {
      const pending = db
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
          ),
        )
        .get()

      if (!pending || restrictedRestoredWorkspaces(db).has(pending.workspaceId)) {
        return null
      }
      return pending
    },
    consent(invitationId: string, sessionId: string, userId: string) {
      return db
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
        .get()?.consent
    },
    personalId(userId: string) {
      return findPersonalWorkspace(db, userId)?.id
    },
    actor(workspaceId: string, userId: string) {
      const actor = db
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
        .where(eq(workspace.id, workspaceId))
        .get()

      if (!actor || restrictedRestoredWorkspaces(db).has(workspaceId)) {
        return null
      }

      return actor
    },
    insertInvitation(record: typeof collaborativeInvitation.$inferInsert) {
      db.insert(collaborativeInvitation).values(record).run()
    },
    saveConsent(record: InvitationConsent) {
      db.delete(workspaceInvitationConsent)
        .where(lte(workspaceInvitationConsent.expiresAt, new Date()))
        .run()
      db.insert(workspaceInvitationConsent).values(record).run()
    },
    existingMember(organizationId: string, userId: string) {
      return db
        .select({ id: collaborativeMember.id })
        .from(collaborativeMember)
        .where(
          and(
            eq(collaborativeMember.organizationId, organizationId),
            eq(collaborativeMember.userId, userId),
          ),
        )
        .get()
    },
    insertMember(record: typeof collaborativeMember.$inferInsert) {
      db.insert(collaborativeMember).values(record).run()
    },
    insertGrant(record: typeof memberConnectionGrant.$inferInsert) {
      db.insert(memberConnectionGrant).values(record).run()
    },
    markAccepted(id: string) {
      db.update(collaborativeInvitation)
        .set({ status: 'accepted', usedAt: new Date() })
        .where(eq(collaborativeInvitation.id, id))
        .run()
    },
    clearConsent(sessionId: string) {
      db.delete(workspaceInvitationConsent)
        .where(eq(workspaceInvitationConsent.sessionId, sessionId))
        .run()
    },
  }
}

type SqliteStore = ReturnType<typeof sqliteInvitationStore>
export type InvitationStore = {
  [K in keyof SqliteStore]: (
    ...args: Parameters<SqliteStore[K]>
  ) => ReturnType<SqliteStore[K]> | Promise<ReturnType<SqliteStore[K]>>
}
