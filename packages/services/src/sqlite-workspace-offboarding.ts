import { and, eq, inArray } from 'drizzle-orm'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { workspaceClientGrantRemovals } from './client-connection-grants.js'
import {
  collaborativeInvitation,
  collaborativeMember,
  userClientAuthorization,
  userClientWorkspaceAccess,
  workspaceInvitationConsent,
} from './collaborative-schema.js'
import { connection, upstreamOAuthAttempt } from './schema.js'
import { pauseConnectionsWithoutCredentialAuthority } from './shared-connection-credentials.js'

function clearWorkspaceClientGrants(
  db: BetterSQLite3Database,
  workspaceId: string,
  userId: string,
) {
  const connections = db
    .select({ id: connection.id })
    .from(connection)
    .where(eq(connection.workspaceId, workspaceId))
    .all()
  const authorizations = db
    .select({
      id: userClientAuthorization.id,
      connectionGrants: userClientAuthorization.connectionGrants,
    })
    .from(userClientAuthorization)
    .where(eq(userClientAuthorization.userId, userId))
    .all()

  const { grantUpdates, workspaceExclusions } = workspaceClientGrantRemovals(
    workspaceId,
    connections,
    authorizations,
  )

  for (const { id, connectionGrants } of grantUpdates) {
    db.update(userClientAuthorization)
      .set({ connectionGrants })
      .where(eq(userClientAuthorization.id, id))
      .run()
  }

  for (const exclusion of workspaceExclusions) {
    db.insert(userClientWorkspaceAccess)
      .values(exclusion)
      .onConflictDoUpdate({
        target: [userClientWorkspaceAccess.authorizationId, userClientWorkspaceAccess.workspaceId],
        set: { enabled: exclusion.enabled },
      })
      .run()
  }
}

export function applySqliteWorkspaceOffboarding(
  db: BetterSQLite3Database,
  workspace: { id: string; organizationId: string },
  member: Pick<typeof collaborativeMember.$inferSelect, 'id' | 'userId'>,
) {
  const pending = and(
    eq(collaborativeInvitation.organizationId, workspace.organizationId),
    eq(collaborativeInvitation.inviterId, member.userId),
    eq(collaborativeInvitation.status, 'pending'),
  )
  const invitations = db.select({ id: collaborativeInvitation.id }).from(collaborativeInvitation)
  db.delete(workspaceInvitationConsent)
    .where(inArray(workspaceInvitationConsent.invitationId, invitations.where(pending)))
    .run()
  db.update(collaborativeInvitation).set({ status: 'canceled' }).where(pending).run()

  db.delete(upstreamOAuthAttempt)
    .where(
      and(
        eq(upstreamOAuthAttempt.workspaceId, workspace.id),
        eq(upstreamOAuthAttempt.ownerId, member.userId),
      ),
    )
    .run()
  clearWorkspaceClientGrants(db, workspace.id, member.userId)
  db.delete(collaborativeMember).where(eq(collaborativeMember.id, member.id)).run()
  pauseConnectionsWithoutCredentialAuthority(db, workspace.id, workspace.organizationId)
}
