import { assignableInvitationRoles } from '@patchbay/contracts'
import { createFileRoute, notFound } from '@tanstack/react-router'
import { InvitationsTable } from '../../../../../components/invitations/invitations-table'
import { PageMain } from '../../../../../components/page'
import { WorkspaceHeading } from '../../../../../components/workspaces/workspace-heading'
import { WorkspacePeopleToolbar } from '../../../../../components/workspaces/workspace-people-toolbar'

export const Route = createFileRoute('/_protected/workspaces/$workspaceId/invite/')({
  beforeLoad: ({ context }) => {
    const { selectedWorkspace, personalId } = context
    if (
      selectedWorkspace.kind !== 'shared' ||
      assignableInvitationRoles(selectedWorkspace.role).length === 0
    ) {
      throw notFound()
    }

    return {
      workspace: selectedWorkspace,
      scope: { personalId, workspaceId: selectedWorkspace.id },
    }
  },
  component: WorkspaceInvitations,
})

function WorkspaceInvitations() {
  const { workspace, scope } = Route.useRouteContext()

  return (
    <PageMain>
      <WorkspaceHeading workspace={workspace} />
      <section aria-labelledby="workspace-invitations-heading" className="space-y-4">
        <h2 id="workspace-invitations-heading" className="text-lg font-semibold">
          Workspace invitations
        </h2>
        <WorkspacePeopleToolbar
          scope={scope}
          name={workspace.name}
          role={workspace.role}
          view="invitations"
        />
        <InvitationsTable scope={{ kind: 'workspace', ...scope }} />
      </section>
    </PageMain>
  )
}
