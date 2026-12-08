import { createFileRoute } from '@tanstack/react-router'
import { WorkspaceActivity } from '../../../components/workspaces/workspace-activity'

export const Route = createFileRoute('/_protected/activity/')({
  staticData: { workspaceFullWidth: true },
  component: () => {
    const { personalWorkspace } = Route.useRouteContext()
    return <WorkspaceActivity key={personalWorkspace.id} personalId={personalWorkspace.id} />
  },
})
