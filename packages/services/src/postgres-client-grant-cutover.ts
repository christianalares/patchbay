import { and, eq, gt, isNull, ne, sql } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import {
  clientGrantCutoverTooLarge,
  createClientGrantSnapshot,
  hasSavedClientGrantCredential,
} from './client-grant-cutover.js'
import { postgresGithubPersonalWorkspace } from './postgres-auth.js'
import {
  postgresConsumerConnectionVisible,
  supportsPostgresConnection,
} from './postgres-connection-state.js'
import { currentMemberGrants } from './postgres-member-grants.js'
import { connection, connectionTool, userClientAuthorization } from './postgres-schema.js'
import { postgresRowLimit } from './postgres-snapshot.js'
import {
  legacyPostgresUserClientConnections,
  postgresUserClientSelectsWorkspace,
} from './postgres-user-clients.js'

async function snapshotClientGrants(
  db: NodePgDatabase,
  authorization: Pick<
    typeof userClientAuthorization.$inferSelect,
    'id' | 'userId' | 'autoIncludeSharedWorkspaces'
  >,
) {
  const snapshot = createClientGrantSnapshot(authorization.id)
  const personal = await postgresGithubPersonalWorkspace(db, authorization.userId)
  if (!personal) {
    return snapshot.grants
  }

  const binding = { ...authorization, workspaceId: personal.id }
  const connections = await legacyPostgresUserClientConnections(db, binding)
  for (const { id } of connections) {
    const [saved] = await db.select().from(connection).where(eq(connection.id, id))
    if (!saved?.workspaceId) {
      continue
    }

    const selectedWorkspace = await postgresUserClientSelectsWorkspace(
      db,
      binding,
      saved.workspaceId,
    )
    if (!selectedWorkspace) {
      continue
    }

    const visible = await postgresConsumerConnectionVisible(db, saved)
    if (!visible || !supportsPostgresConnection(saved)) {
      continue
    }

    if (!hasSavedClientGrantCredential(saved)) {
      snapshot.include(id)
      continue
    }

    const [member] =
      saved.workspaceId === personal.id ? [] : await currentMemberGrants(db, binding.userId, id)
    const tools = await db
      .select({
        id: connectionTool.id,
        fingerprint: connectionTool.fingerprint,
        observationRevision: connectionTool.observationRevision,
        ownerClassification: connectionTool.ownerClassification,
        classificationFingerprint: connectionTool.classificationFingerprint,
        classificationObservationRevision: connectionTool.classificationObservationRevision,
      })
      .from(connectionTool)
      .where(
        and(
          eq(connectionTool.connectionId, id),
          eq(connectionTool.available, true),
          ne(connectionTool.definition, ''),
        ),
      )
      .orderBy(connectionTool.name)
    snapshot.include(id, tools, member?.grant)
  }

  return snapshot.grants
}

export async function convertPostgresClientGrants(db: NodePgDatabase, epoch: string) {
  const retained = await db
    // This cutover precedes later columns on a fresh install and on an older upgrade.
    .select({
      id: userClientAuthorization.id,
      userId: userClientAuthorization.userId,
      autoIncludeSharedWorkspaces: userClientAuthorization.autoIncludeSharedWorkspaces,
    })
    .from(userClientAuthorization)
    .where(
      and(
        eq(userClientAuthorization.epoch, epoch),
        gt(userClientAuthorization.expiresAt, Date.now()),
        isNull(userClientAuthorization.revokedAt),
        isNull(userClientAuthorization.connectionGrants),
      ),
    )

  for (const authorization of retained) {
    const { id } = authorization
    const connectionGrants = await snapshotClientGrants(db, authorization)
    const [stored] = await db
      .update(userClientAuthorization)
      .set({ connectionGrants })
      .where(eq(userClientAuthorization.id, id))
      .returning({
        bytes: sql<number>`octet_length(row_to_json("user_client_authorization")::text)`,
      })

    if (!stored || stored.bytes > postgresRowLimit('user_client_authorization')) {
      throw clientGrantCutoverTooLarge(id)
    }
  }
}
