import type { ConnectionSettings } from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import type { connection, WorkspaceCredentialProvenance } from './postgres-schema.js'

type Saved = typeof connection.$inferSelect
type StaticCredential = Extract<
  ConnectionSettings['credential'],
  {
    type: 'bearer' | 'header'
  }
>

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

export function workspaceConnectionPaused() {
  return new OperationError(
    'WORKSPACE_CONNECTION_PAUSED',
    'This Shared Connection is paused. A Workspace Owner or Admin must replace its provider credential.',
  )
}
