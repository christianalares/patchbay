import { OperationError } from '@patchbay/utils'
import { and, eq, sql } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { collaborativeMember, connection, connectionTool, workspace } from './postgres-schema.js'
import {
  workspaceConnectionPaused,
  workspaceCredentialSource,
} from './shared-connection-credentials.js'
import { storageCapabilityUnavailable } from './storage-configuration.js'
import { toolObservationChanges } from './tool-observations.js'
import { assertWorkspaceConnectionNetwork } from './workspace-connection-network.js'

type SavedConnection = typeof connection.$inferSelect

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
  if (!scope.organizationId) {
    return false
  }
  const source = workspaceCredentialSource(
    saved,
    saved.workspaceCredentialProvenance,
    null,
    saved.credentialGeneration,
  )
  if (!source || source.kind === 'team') {
    return !source
  }

  const [member] = await db
    .select({ id: collaborativeMember.id })
    .from(collaborativeMember)
    .where(
      and(
        eq(collaborativeMember.id, source.memberId),
        eq(collaborativeMember.userId, source.userId),
        eq(collaborativeMember.organizationId, scope.organizationId),
      ),
    )

  return !member
}

export function assertSupportedConnection(saved: SavedConnection) {
  if (
    (saved.adapter !== 'remote-mcp' && saved.adapter !== 'openapi') ||
    (saved.adapter === 'openapi') !== (saved.openapiDocument !== null) ||
    !['none', 'bearer', 'header', 'oauth'].includes(saved.credentialType) ||
    saved.credentialScopes.length ||
    (saved.credentialType === 'oauth') !== (saved.oauthBinding !== null) ||
    (saved.oauthRefreshPending && saved.credentialType !== 'oauth')
  ) {
    throw storageCapabilityUnavailable()
  }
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
