import { and, eq, gt, isNull, sql } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import type { ClientConnectionGrants } from './client-connection-grants.js'
import {
  assertClientGrantCutoverCapacity,
  clientGrantCutoverTooLarge,
  hasSavedClientGrantCredential,
  retainedToolSelections,
} from './client-grant-cutover.js'
import { postgresGithubPersonalWorkspace } from './postgres-auth.js'
import {
  observedTools,
  postgresConsumerConnectionVisible,
  supportsPostgresConnection,
} from './postgres-connection-state.js'
import { currentMemberGrants } from './postgres-member-grants.js'
import { connection, userClientAuthorization } from './postgres-schema.js'
import { postgresRowLimit } from './postgres-snapshot.js'
import {
  legacyPostgresUserClientConnections,
  postgresUserClientSelectsWorkspace,
} from './postgres-user-clients.js'

async function snapshotClientGrants(
  db: NodePgDatabase,
  authorization: typeof userClientAuthorization.$inferSelect,
) {
  const grants: ClientConnectionGrants = {}
  const personal = await postgresGithubPersonalWorkspace(db, authorization.userId)
  if (!personal) {
    return grants
  }

  const binding = { ...authorization, workspaceId: personal.id }
  const connections = await legacyPostgresUserClientConnections(db, binding)
  for (const { id } of connections) {
    const [saved] = await db.select().from(connection).where(eq(connection.id, id))
    if (
      !saved?.workspaceId ||
      !(await postgresUserClientSelectsWorkspace(db, binding, saved.workspaceId)) ||
      !(await postgresConsumerConnectionVisible(db, saved)) ||
      !supportsPostgresConnection(saved)
    ) {
      continue
    }

    grants[id] = {}
    if (!hasSavedClientGrantCredential(saved)) {
      continue
    }

    const [member] =
      saved.workspaceId === personal.id ? [] : await currentMemberGrants(db, binding.userId, id)
    const tools = await observedTools(db, id)
    grants[id] = retainedToolSelections(tools, member?.grant)
  }

  return grants
}

export async function convertPostgresClientGrants(db: NodePgDatabase, epoch: string) {
  const retained = await db
    .select()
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
    assertClientGrantCutoverCapacity(id, connectionGrants)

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
