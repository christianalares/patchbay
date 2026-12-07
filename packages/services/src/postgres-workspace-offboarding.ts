import { and, eq, inArray, or } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { workspaceClientGrantRemovals } from './client-connection-grants.js'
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
  const authorizations = await db
    .select({
      id: userClientAuthorization.id,
      connectionGrants: userClientAuthorization.connectionGrants,
    })
    .from(userClientAuthorization)
    .where(eq(userClientAuthorization.userId, userId))

  const { grantUpdates, workspaceExclusions } = workspaceClientGrantRemovals(
    workspaceId,
    connections,
    authorizations,
  )

  for (const { id, connectionGrants } of grantUpdates) {
    await db
      .update(userClientAuthorization)
      .set({ connectionGrants })
      .where(eq(userClientAuthorization.id, id))
  }

  for (const exclusion of workspaceExclusions) {
    await db
      .insert(userClientWorkspaceAccess)
      .values(exclusion)
      .onConflictDoUpdate({
        target: [userClientWorkspaceAccess.authorizationId, userClientWorkspaceAccess.workspaceId],
        set: { enabled: exclusion.enabled },
      })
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
