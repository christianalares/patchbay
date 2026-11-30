import { createFileRoute, Outlet } from '@tanstack/react-router'
import { ConnectionWorkspaceContext } from '../../../../../components/connections/connection-workspace'
import { canManageConnections } from '../../../../../components/workspaces/workspace-connections'

export const Route = createFileRoute('/_protected/workspaces/$workspaceId/connections')({
  component: ConnectionsLayout,
})

function ConnectionsLayout() {
  const { personalId, selectedWorkspace } = Route.useRouteContext()

  return (
    <ConnectionWorkspaceContext.Provider
      key={`${personalId}:${selectedWorkspace.id}`}
      value={{
        personalId,
        workspaceId: selectedWorkspace.id,
        name: selectedWorkspace.name,
        kind: selectedWorkspace.kind,
        manage: canManageConnections(selectedWorkspace),
        providerIntegrations: selectedWorkspace.providerIntegrations,
        toolClassification: selectedWorkspace.capabilities.toolClassification,
      }}
    >
      <Outlet />
    </ConnectionWorkspaceContext.Provider>
  )
}
