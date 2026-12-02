import { assignableInvitationRoles } from '@patchbay/contracts'
import { Link } from '@tanstack/react-router'
import type { ConnectionWorkspace } from '../../lib/connection-workspace'
import { modals } from '../../overlays'
import { Icon } from '../icon'
import { Button } from '../ui/button'
import { tabsListVariants, tabsTriggerClassName } from '../ui/tabs'

export function WorkspacePeopleToolbar({
  scope,
  name,
  role,
  view,
}: {
  scope: ConnectionWorkspace
  name: string
  role: Parameters<typeof assignableInvitationRoles>[0]
  view: 'members' | 'invitations'
}) {
  const roles = assignableInvitationRoles(role)
  if (roles.length === 0) {
    return null
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <nav aria-label="Workspace people" className={tabsListVariants()}>
        <Link
          to="/workspaces/$workspaceId"
          params={{ workspaceId: scope.workspaceId }}
          activeOptions={{ exact: true }}
          activeProps={{ 'data-active': '' }}
          className={tabsTriggerClassName}
        >
          Members
        </Link>
        <Link
          to="/workspaces/$workspaceId/invite"
          params={{ workspaceId: scope.workspaceId }}
          activeOptions={{ exact: true }}
          activeProps={{ 'data-active': '' }}
          className={tabsTriggerClassName}
        >
          Invitations
        </Link>
      </nav>
      <Button
        onClick={() =>
          modals.pushModal('createInvitation', { kind: 'workspace', scope, name, roles })
        }
      >
        <Icon name="plus" data-icon="inline-start" />
        {view === 'members' ? 'Invite member' : 'Create invitation'}
      </Button>
    </div>
  )
}
