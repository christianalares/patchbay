import { createFileRoute, redirect } from '@tanstack/react-router'
import { AddConnection } from '../../../../../../components/connections/add-connection'

export const Route = createFileRoute('/_protected/workspaces/$workspaceId/connections/new/')({
  beforeLoad: ({ context, params }) => {
    if (!context.selectedWorkspace.providerIntegrations) {
      throw redirect({
        to: '/workspaces/$workspaceId/connections/new/mcp',
        params: { workspaceId: params.workspaceId },
      })
    }
  },
  component: AddConnection,
})
