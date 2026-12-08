import { createFileRoute } from '@tanstack/react-router'
import { PageMain } from '../../../../components/page'
import { ProfileDetails } from '../../../../components/workspaces/profile-details'
import { WorkspaceHeading } from '../../../../components/workspaces/workspace-heading'
import { WorkspaceMembers } from '../../../../components/workspaces/workspace-members'
import { WorkspacePeopleToolbar } from '../../../../components/workspaces/workspace-people-toolbar'
import type { QueryOutput } from '../../../../queries'

export const Route = createFileRoute('/_protected/workspaces/$workspaceId/')({
  component: Workspace,
})

function Workspace() {
  const { personalId, personalWorkspace, selectedWorkspace } = Route.useRouteContext()
  return (
    <PageMain>
      <WorkspaceHeading workspace={selectedWorkspace} />
      {selectedWorkspace.kind === 'shared' && (
        <SharedWorkspace
          key={selectedWorkspace.id}
          personalId={personalId}
          workspace={selectedWorkspace}
        />
      )}
      {selectedWorkspace.kind === 'personal' && personalWorkspace && (
        <ProfileDetails workspace={personalWorkspace} />
      )}
    </PageMain>
  )
}

function SharedWorkspace({
  personalId,
  workspace,
}: {
  personalId: string
  workspace: Extract<QueryOutput['workspaces']['inspect'], { kind: 'shared' }>
}) {
  const scope = { personalId, workspaceId: workspace.id }

  return (
    <section aria-labelledby="workspace-members-heading" className="min-w-0 space-y-4">
      <h2 id="workspace-members-heading" className="text-lg font-semibold">
        Workspace members
      </h2>
      <WorkspacePeopleToolbar
        scope={scope}
        name={workspace.name}
        role={workspace.role}
        view="members"
      />
      <WorkspaceMembers scope={scope} />
    </section>
  )
}
