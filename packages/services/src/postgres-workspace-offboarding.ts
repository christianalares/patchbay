import { and, eq, inArray, or } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { removeClientConnectionGrants } from './client-connection-grants.js'
import { pauseConnectionsWithoutCredentialAuthority } from './postgres-connection-state.js'
import {
  collaborativeInvitation,
  collaborativeMember,
  connection,
  upstreamOauthAttempt,
  userClientAuthorization,
  userClientWorkspaceAccess,
  workspaceInvitationConsent,
} from './postgres-schema.js'

async function clearWorkspaceClientGrants(db: NodePgDatabase, workspaceId: string, userId: string) {
  const connections = await db
    .select({ id: connection.id })
    .from(connection)
    .where(eq(connection.workspaceId, workspaceId))
  const connectionIds = new Set(connections.map(({ id }) => id))
  const authorizations = await db
    .select({
      id: userClientAuthorization.id,
      connectionGrants: userClientAuthorization.connectionGrants,
    })
    .from(userClientAuthorization)
    .where(eq(userClientAuthorization.userId, userId))

  for (const { id, connectionGrants } of authorizations) {
    if (connectionGrants === null) {
      // Retained Clients keep their Workspace defaults, with this Workspace excluded.
      await db
        .insert(userClientWorkspaceAccess)
        .values({ authorizationId: id, workspaceId, enabled: false })
        .onConflictDoUpdate({
          target: [
            userClientWorkspaceAccess.authorizationId,
            userClientWorkspaceAccess.workspaceId,
          ],
          set: { enabled: false },
        })
      continue
    }

    const remaining = removeClientConnectionGrants(connectionGrants, connectionIds)
    if (remaining) {
      await db
        .update(userClientAuthorization)
        .set({ connectionGrants: remaining })
        .where(eq(userClientAuthorization.id, id))
    }
  }
}

export async function applyPostgresWorkspaceOffboarding(
  db: NodePgDatabase,
  workspace: { id: string; organizationId: string },
  member: Pick<typeof collaborativeMember.$inferSelect, 'id' | 'userId'>,
) {
  const pending = and(
    eq(collaborativeInvitation.organizationId, workspace.organizationId),
    eq(collaborativeInvitation.inviterId, member.userId),
    eq(collaborativeInvitation.status, 'pending'),
  )
  const invitations = db.select({ id: collaborativeInvitation.id }).from(collaborativeInvitation)
  await db
    .delete(workspaceInvitationConsent)
    .where(inArray(workspaceInvitationConsent.invitationId, invitations.where(pending)))
  await db.update(collaborativeInvitation).set({ status: 'canceled' }).where(pending)

  await clearWorkspaceClientGrants(db, workspace.id, member.userId)
  await db.delete(collaborativeMember).where(eq(collaborativeMember.id, member.id))
  const paused = await pauseConnectionsWithoutCredentialAuthority(
    db,
    workspace.id,
    workspace.organizationId,
  )

  const connections = db
    .select({ id: connection.id })
    .from(connection)
    .where(eq(connection.workspaceId, workspace.id))
  await db
    .delete(upstreamOauthAttempt)
    .where(
      or(
        inArray(upstreamOauthAttempt.connectionId, paused),
        and(
          eq(upstreamOauthAttempt.userId, member.userId),
          inArray(upstreamOauthAttempt.connectionId, connections),
        ),
      ),
    )
}
