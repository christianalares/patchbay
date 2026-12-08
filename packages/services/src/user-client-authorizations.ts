import { OperationError } from '@patchbay/utils'
import type { ClientConnectionGrants } from './client-connection-grants.js'
import type { userClientAuthorization } from './postgres-schema.js'

export type UserClientAuthority = {
  userId: string
  personalId: string
  assert(): void
}
type SavedAuthorization = typeof userClientAuthorization.$inferSelect
type WorkspaceAccessDefaults = Pick<SavedAuthorization, 'autoIncludeSharedWorkspaces'> & {
  workspaceId: string
}
type ClientWorkspace = { id: string; name: string; kind: 'personal' | 'shared' }

export function includedByDefault(authorization: WorkspaceAccessDefaults, workspaceId: string) {
  return workspaceId === authorization.workspaceId || authorization.autoIncludeSharedWorkspaces
}

export function clientGrantedConnectionIds(
  authorizations: Pick<SavedAuthorization, 'connectionGrants'>[],
) {
  return [
    ...new Set(
      authorizations.flatMap(({ connectionGrants }) => Object.keys(connectionGrants ?? {})),
    ),
  ]
}

export function scopedWorkspaceAccess(
  workspaces: ClientWorkspace[],
  grants: ClientConnectionGrants,
  workspaceByConnection: ReadonlyMap<string, string | null>,
) {
  const granted = new Set(Object.keys(grants).map((id) => workspaceByConnection.get(id)))

  return {
    editable: false,
    autoIncludeSharedWorkspaces: false,
    workspaces: workspaces.map((entry) => ({ ...entry, enabled: granted.has(entry.id) })),
  }
}

export function assertClientManagementWorkspace(
  authority: UserClientAuthority,
  personalId: string,
) {
  if (personalId !== authority.personalId) {
    throw new OperationError(
      'UNAUTHORIZED',
      'Your GitHub session changed. Sign in again to manage your Clients.',
    )
  }
}

export function clientAuthorizationUnavailable() {
  return new OperationError(
    'CLIENT_AUTHORIZATION_UNAVAILABLE',
    'This Client Authorization is unavailable.',
  )
}

export function editableClientGrants(connectionGrants: ClientConnectionGrants | null) {
  if (connectionGrants === null) {
    throw clientAuthorizationUnavailable()
  }

  return connectionGrants
}

export function personalAuthorizationSummary(
  saved: Pick<SavedAuthorization, 'id' | 'label' | 'createdAt' | 'expiresAt' | 'revokedAt'>,
  active: boolean,
  registration: Record<string, unknown> | undefined,
) {
  const status: 'active' | 'inactive' | 'revoked' =
    saved.revokedAt !== null ? 'revoked' : active ? 'active' : 'inactive'
  const grantTypes = registration?.grant_types
  const accessOnly = Array.isArray(grantTypes) && !grantTypes.includes('refresh_token')

  return {
    id: saved.id,
    label: saved.label,
    status,
    createdAt: new Date(saved.createdAt).toISOString(),
    expiresAt: accessOnly ? null : new Date(saved.expiresAt).toISOString(),
  }
}

export function assertRevokedAuthorization(saved: Pick<SavedAuthorization, 'revokedAt'>) {
  if (saved.revokedAt === null) {
    throw new OperationError(
      'CLIENT_AUTHORIZATION_UNAVAILABLE',
      'Revoke this client before deleting its entry.',
    )
  }
}
