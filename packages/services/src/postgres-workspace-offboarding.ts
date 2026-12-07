import { and, eq, inArray, or } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { pauseConnectionsWithoutCredentialAuthority } from './postgres-connection-state.js'
import {
  collaborativeInvitation,
  collaborativeMember,
  connection,
  upstreamOauthAttempt,
  workspaceInvitationConsent,
} from './postgres-schema.js'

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
