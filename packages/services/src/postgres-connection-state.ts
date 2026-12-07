import { OperationError } from '@patchbay/utils'
import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { postgresConnectionRepair } from './postgres-recovery-state.js'
import { collaborativeMember, connection, connectionTool, workspace } from './postgres-schema.js'
import {
  workspaceConnectionPaused,
  workspaceCredentialSource,
} from './shared-connection-credentials.js'
import { storageCapabilityUnavailable } from './storage-configuration.js'
import { toolObservationChanges } from './tool-observations.js'
import { assertWorkspaceConnectionNetwork } from './workspace-connection-network.js'

type SavedConnection = typeof connection.$inferSelect
type CredentialBinding = Pick<
  SavedConnection,
  'id' | 'endpoint' | 'workspaceCredentialProvenance' | 'credentialGeneration'
>

export async function connectionInWorkspace(db: NodePgDatabase, workspaceId: string, id: string) {
  const [saved] = await db
    .select()
    .from(connection)
    .where(and(eq(connection.id, id), eq(connection.workspaceId, workspaceId)))
  if (!saved) {
    throw new OperationError('CONNECTION_UNAVAILABLE', 'Connection not found in this Workspace.')
  }

  return saved
}

export async function connectionPaused(db: NodePgDatabase, saved: SavedConnection) {
  if (saved.workspaceCredentialPaused) {
    return true
  }
  if (!saved.encryptedCredential) {
    return false
  }
  if (!saved.workspaceId) {
    return true
  }
  const [scope] = await db
    .select({ organizationId: workspace.organizationId })
    .from(workspace)
    .where(eq(workspace.id, saved.workspaceId))
  if (!scope) {
    return true
  }
  const { organizationId } = scope
  if (!organizationId) {
    return false
  }

  return lacksSharedCredentialAuthority(saved, async (memberId, userId) => {
    const [member] = await db
      .select({ id: collaborativeMember.id })
      .from(collaborativeMember)
      .where(
        and(
          eq(collaborativeMember.id, memberId),
          eq(collaborativeMember.userId, userId),
          eq(collaborativeMember.organizationId, organizationId),
        ),
      )

    return !!member
  })
}

async function lacksSharedCredentialAuthority(
  saved: CredentialBinding,
  hasMember: (memberId: string, userId: string) => boolean | Promise<boolean>,
) {
  const source = workspaceCredentialSource(
    saved,
    saved.workspaceCredentialProvenance,
    null,
    saved.credentialGeneration,
  )
  if (!source) {
    return true
  }
  if (source.kind === 'team') {
    return false
  }

  const memberExists = await hasMember(source.memberId, source.userId)

  return !memberExists
}

export async function pauseConnectionsWithoutCredentialAuthority(
  db: NodePgDatabase,
  workspaceId: string,
  organizationId: string,
) {
  const credentials = await db
    .select({
      id: connection.id,
      endpoint: connection.endpoint,
      credentialGeneration: connection.credentialGeneration,
      workspaceCredentialProvenance: connection.workspaceCredentialProvenance,
    })
    .from(connection)
    .where(
      and(
        eq(connection.workspaceId, workspaceId),
        eq(connection.workspaceCredentialPaused, false),
        isNotNull(connection.encryptedCredential),
      ),
    )
  if (!credentials.length) {
    return []
  }

  const members = await db
    .select({ id: collaborativeMember.id, userId: collaborativeMember.userId })
    .from(collaborativeMember)
    .where(eq(collaborativeMember.organizationId, organizationId))
  const userByMember = new Map(members.map(({ id, userId }) => [id, userId]))
  const affected: string[] = []
  for (const saved of credentials) {
    const unowned = await lacksSharedCredentialAuthority(saved, (memberId, userId) => {
      return userByMember.get(memberId) === userId
    })
    if (unowned) {
      affected.push(saved.id)
    }
  }
  if (affected.length) {
    await db
      .update(connection)
      .set({ workspaceCredentialPaused: true, revision: sql`${connection.revision} + 1` })
      .where(inArray(connection.id, affected))
  }

  return affected
}

export function supportsPostgresConnection(saved: SavedConnection) {
  return (
    (saved.adapter === 'remote-mcp' || saved.adapter === 'openapi') &&
    (saved.adapter === 'openapi') === (saved.openapiDocument !== null) &&
    ['none', 'bearer', 'header', 'oauth'].includes(saved.credentialType) &&
    !saved.credentialScopes.length &&
    (saved.credentialType === 'oauth') === (saved.oauthBinding !== null) &&
    (!saved.oauthRefreshPending || saved.credentialType === 'oauth')
  )
}

export function assertSupportedConnection(saved: SavedConnection) {
  if (!supportsPostgresConnection(saved)) {
    throw storageCapabilityUnavailable()
  }
}

export async function postgresConsumerConnectionVisible(
  db: NodePgDatabase,
  saved: SavedConnection,
) {
  const recovery = await postgresConnectionRepair(db, saved.id)

  return (!recovery || recovery.state === 'repaired') && !(await connectionPaused(db, saved))
}

export async function assertConnectionReady(db: NodePgDatabase, saved: SavedConnection) {
  assertSupportedConnection(saved)
  assertWorkspaceConnectionNetwork(saved.workspaceId, saved)
  if (await connectionPaused(db, saved)) {
    throw workspaceConnectionPaused()
  }
  if (
    saved.credentialStatus !== 'ready' ||
    (saved.credentialType !== 'none' && !saved.encryptedCredential)
  ) {
    throw new OperationError(
      'CONNECTION_REAUTH_REQUIRED',
      "Replace this Connection's rejected credential before trying again.",
    )
  }
}

export function observedTools(db: NodePgDatabase, connectionId: string) {
  return db
    .select()
    .from(connectionTool)
    .where(eq(connectionTool.connectionId, connectionId))
    .orderBy(connectionTool.name)
}

export async function installObservation(
  db: NodePgDatabase,
  connectionId: string,
  tools: Parameters<typeof toolObservationChanges>[1],
) {
  const previous = await observedTools(db, connectionId)
  const { missing, records } = toolObservationChanges(connectionId, tools, previous)
  for (const old of missing) {
    await db
      .update(connectionTool)
      .set({
        available: false,
        definition: null,
        observationRevision: sql`${connectionTool.observationRevision} + 1`,
        reason: 'No longer advertised by the upstream.',
      })
      .where(eq(connectionTool.id, old.id))
  }

  for (const record of records) {
    await db.insert(connectionTool).values(record).onConflictDoUpdate({
      target: connectionTool.id,
      set: record,
    })
  }
  return records
}

export function sameConnectionBinding(current: SavedConnection, prepared: SavedConnection) {
  return (
    current.revision === prepared.revision &&
    current.targetRevision === prepared.targetRevision &&
    current.credentialRevision === prepared.credentialRevision &&
    current.credentialGeneration === prepared.credentialGeneration &&
    !current.oauthRefreshPending
  )
}

export function rejectCredential(db: NodePgDatabase, saved: SavedConnection) {
  return db
    .update(connection)
    .set({ credentialStatus: 'reauth-required' })
    .where(
      and(
        eq(connection.id, saved.id),
        eq(connection.credentialGeneration, saved.credentialGeneration),
        eq(connection.credentialRevision, saved.credentialRevision),
      ),
    )
}
