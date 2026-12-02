import { createFileRoute, notFound } from '@tanstack/react-router'
import { WorkspaceDirectory } from '../../../components/workspaces/workspace-directory'
export const Route = createFileRoute('/_protected/workspaces/')({
  beforeLoad: ({ context }) => {
    if (!context.personalWorkspace) {
      throw notFound()
    }
    return { personalId: context.personalWorkspace.id }
  },
  component: () => <WorkspaceDirectory personalId={Route.useRouteContext().personalId} />,
})
