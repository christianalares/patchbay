import {
  assignableInvitationRoles,
  personalShortcutPrefix,
  personalWorkspaceName,
} from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import type { collaborativeMember } from './postgres-schema.js'

export function personalWorkspaceSummary(id: string) {
  return {
    id,
    kind: 'personal' as const,
    name: personalWorkspaceName,
    shortcutPrefix: personalShortcutPrefix,
  }
}

export function assertWorkspaceRole(role: string, access: 'read' | 'manage') {
  if (access === 'manage' && role !== 'owner' && role !== 'admin') {
    throw new OperationError(
      'FORBIDDEN',
      "Only Workspace Owners and Admins can manage this Workspace's resources.",
    )
  }
}

export function canRemoveWorkspaceMember(
  actor: typeof collaborativeMember.$inferSelect.role,
  target: typeof collaborativeMember.$inferSelect.role,
  isSelf: boolean,
) {
  return !isSelf && target !== 'owner' && assignableInvitationRoles(actor).includes(target)
}

export function workspaceUnavailable() {
  return new OperationError('WORKSPACE_UNAVAILABLE', 'Workspace not found.')
}
