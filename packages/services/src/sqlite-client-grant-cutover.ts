import { and, eq, gt, isNull, ne, sql } from 'drizzle-orm'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import {
  clientGrantCutoverTooLarge,
  createClientGrantSnapshot,
  hasSavedClientGrantCredential,
  maxSqliteClientGrantBytes,
} from './client-grant-cutover.js'
import { collaborativeMode, userClientAuthorization } from './collaborative-schema.js'
import { githubPersonalWorkspace } from './collaborative-workspaces.js'
import { consumerConnectionVisible } from './consumer-tools.js'
import { currentMemberConnectionGrant } from './member-connection-grants.js'
import { connection, connectionTool, installation } from './schema.js'
import {
  legacyUserClientConnections,
  userClientSelectsWorkspace,
} from './user-client-authorizations.js'

function snapshotClientGrants(
  db: BetterSQLite3Database,
  authorization: typeof userClientAuthorization.$inferSelect,
) {
  const snapshot = createClientGrantSnapshot(authorization.id)
  const personal = githubPersonalWorkspace(db, authorization.userId)
  if (!personal) {
    return snapshot.grants
  }

  const binding = { ...authorization, workspaceId: personal.id }
  for (const { id } of legacyUserClientConnections(db, binding)) {
    const saved = db.select().from(connection).where(eq(connection.id, id)).get()
    if (
      !saved ||
      !userClientSelectsWorkspace(db, binding, saved.workspaceId) ||
      !consumerConnectionVisible(db, saved)
    ) {
      continue
    }

    if (!hasSavedClientGrantCredential(saved)) {
      snapshot.include(id)
      continue
    }

    const member = currentMemberConnectionGrant(db, binding.userId, id)
    const tools = db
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
      .all()
    snapshot.include(id, tools, member)
  }

  return snapshot.grants
}

export function convertSqliteClientGrants(db: BetterSQLite3Database) {
  if (!db.select().from(collaborativeMode).get()) {
    return
  }

  const state = db.select({ epoch: installation.authorityEpoch }).from(installation).get()
  if (!state?.epoch) {
    return
  }

  const retained = db
    .select()
    .from(userClientAuthorization)
    .where(
      and(
        eq(userClientAuthorization.epoch, state.epoch),
        gt(userClientAuthorization.expiresAt, Date.now()),
        isNull(userClientAuthorization.revokedAt),
        isNull(userClientAuthorization.connectionGrants),
      ),
    )
    .all()

  for (const authorization of retained) {
    const { id } = authorization
    const connectionGrants = snapshotClientGrants(db, authorization)
    const { bytes } = db
      .update(userClientAuthorization)
      .set({ connectionGrants })
      .where(eq(userClientAuthorization.id, id))
      .returning({
        bytes: sql<number>`length(CAST(${userClientAuthorization.connectionGrants} AS BLOB))`,
      })
      .get()
    if (bytes > maxSqliteClientGrantBytes) {
      throw clientGrantCutoverTooLarge(id)
    }
  }
}
