import type { ConnectionSettings } from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import { and, eq, inArray, sql } from 'drizzle-orm'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import type { ConnectionAuthority } from './connection-authority.js'
import {
  collaborativeMember,
  connection,
  upstreamOAuthAttempt,
  type WorkspaceCredentialProvenance,
  workspace,
} from './schema.js'

type Saved = typeof connection.$inferSelect
type StaticCredential = Extract<
  ConnectionSettings['credential'],
  {
    type: 'bearer' | 'header'
  }
>

export function sharedWorkspaceOrganizationId(db: BetterSQLite3Database, workspaceId: string) {
  return db
    .select({ id: workspace.organizationId })
    .from(workspace)
    .where(eq(workspace.id, workspaceId))
    .get()?.id
}

export function workspaceCredentialProvenance(
  db: BetterSQLite3Database,
  authority: ConnectionAuthority,
  saved: Pick<Saved, 'id' | 'workspaceId' | 'endpoint'>,
  scopeId: string | null,
  generation: number,
  provider: WorkspaceCredentialProvenance['provider'],
  teamControl?: StaticCredential['teamControl'],
): WorkspaceCredentialProvenance | null {
  const workspaceId = saved.workspaceId
  const organizationId = workspaceId && sharedWorkspaceOrganizationId(db, workspaceId)

  if (!organizationId) {
    if (teamControl) {
      throw new OperationError(
        'INPUT_INVALID',
        'Team control can only be confirmed in a Shared Workspace.',
      )
    }

    return null
  }

  if (!('workspaceId' in authority) || authority.workspaceId !== workspaceId) {
    throw workspaceConnectionPaused()
  }

  authority.assertWorkspace('manage')
  const member = db
    .select({ id: collaborativeMember.id, role: collaborativeMember.role })
    .from(collaborativeMember)
    .where(
      and(
        eq(collaborativeMember.organizationId, organizationId),
        eq(collaborativeMember.userId, authority.userId),
      ),
    )
    .get()

  if (!member || (member.role !== 'owner' && member.role !== 'admin')) {
    throw workspaceConnectionPaused()
  }

  return bindWorkspaceCredentialProvenance(
    saved,
    scopeId,
    generation,
    provider,
    member.id,
    authority.userId,
    teamControl,
  )
}

export function bindWorkspaceCredentialProvenance(
  saved: Pick<Saved, 'id' | 'endpoint'>,
  scopeId: string | null,
  generation: number,
  provider: WorkspaceCredentialProvenance['provider'],
  memberId: string,
  userId: string,
  teamControl?: StaticCredential['teamControl'],
): WorkspaceCredentialProvenance {
  const binding = {
    connectionId: saved.id,
    scopeId,
    generation,
    memberId,
    userId,
    provider,
  }

  if (teamControl) {
    return {
      ...binding,
      authority: 'team',
      attestation: { endpoint: saved.endpoint, ...teamControl },
    }
  }

  return { ...binding, authority: 'member' }
}

export function workspaceCredentialSource(
  saved: Pick<Saved, 'id' | 'endpoint'>,
  provenance: WorkspaceCredentialProvenance | null | undefined,
  scopeId: string | null,
  generation: number,
) {
  if (
    !provenance ||
    provenance.connectionId !== saved.id ||
    provenance.scopeId !== scopeId ||
    provenance.generation !== generation
  ) {
    return undefined
  }

  if (provenance.authority === 'team') {
    return provenance.attestation?.independent === true &&
      provenance.attestation.endpoint === saved.endpoint &&
      provenance.attestation.resource.length > 0
      ? { kind: 'team' as const }
      : undefined
  }

  if (provenance.authority !== 'member' || !provenance.memberId || !provenance.userId) {
    return undefined
  }

  return { kind: 'member' as const, memberId: provenance.memberId, userId: provenance.userId }
}

function hasUnownedCredential(db: BetterSQLite3Database, saved: Saved, organizationId: string) {
  function hasAuthority(
    provenance: WorkspaceCredentialProvenance | null | undefined,
    scopeId: string | null,
    generation: number,
  ) {
    const source = workspaceCredentialSource(saved, provenance, scopeId, generation)
    if (!source || source.kind === 'team') {
      return source?.kind === 'team'
    }

    return !!db
      .select({ id: collaborativeMember.id })
      .from(collaborativeMember)
      .where(
        and(
          eq(collaborativeMember.id, source.memberId),
          eq(collaborativeMember.userId, source.userId),
          eq(collaborativeMember.organizationId, organizationId),
        ),
      )
      .get()
  }

  return (
    (!!saved.encryptedCredential &&
      !hasAuthority(saved.workspaceCredentialProvenance, null, saved.credentialGeneration)) ||
    saved.credentialScopes.some((scope) => {
      return !hasAuthority(scope.provenance, scope.id, scope.credentialGeneration)
    })
  )
}

export function workspaceConnectionIsPaused(db: BetterSQLite3Database, saved: Saved) {
  return saved.workspaceCredentialPaused || hasUnownedWorkspaceCredential(db, saved)
}

export function hasUnownedWorkspaceCredential(db: BetterSQLite3Database, saved: Saved) {
  if (!saved.workspaceId || (!saved.encryptedCredential && saved.credentialScopes.length === 0)) {
    return false
  }

  const organizationId = sharedWorkspaceOrganizationId(db, saved.workspaceId)

  return !!organizationId && hasUnownedCredential(db, saved, organizationId)
}

export function pauseConnectionsWithoutCredentialAuthority(
  db: BetterSQLite3Database,
  workspaceId: string,
  organizationId: string,
) {
  const affected = db
    .select()
    .from(connection)
    .where(eq(connection.workspaceId, workspaceId))
    .all()
    .filter((saved) => {
      return !saved.workspaceCredentialPaused && hasUnownedCredential(db, saved, organizationId)
    })

  if (affected.length === 0) {
    return
  }

  const ids = affected.map(({ id }) => id)
  db.update(connection)
    .set({
      workspaceCredentialPaused: true,
      revision: sql`${connection.revision} + 1`,
    })
    .where(inArray(connection.id, ids))
    .run()
  db.delete(upstreamOAuthAttempt).where(inArray(upstreamOAuthAttempt.connectionId, ids)).run()
}

export function assertWorkspaceConnectionActive(db: BetterSQLite3Database, saved: Saved) {
  if (workspaceConnectionIsPaused(db, saved)) {
    throw workspaceConnectionPaused()
  }
}

export function workspaceConnectionPaused() {
  return new OperationError(
    'WORKSPACE_CONNECTION_PAUSED',
    'This Shared Connection is paused. A Workspace Owner or Admin must replace its provider credential.',
  )
}
