import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { DashboardBreadcrumbs } from '../../../../../../components/dashboard/dashboard-breadcrumbs'
import { WorkspaceConnectionLayout } from '../../../../../../components/workspaces/workspace-connections'
import { connectionAccessDenied } from '../../../../../../lib/connection-workspace'
import { queryOptions } from '../../../../../../queries'

export const Route = createFileRoute(
  '/_protected/workspaces/$workspaceId/connections/$connectionId',
)({
  staticData: { headerBreadcrumbs: ConnectionBreadcrumbs },
  component: Screen,
})

function ConnectionBreadcrumbs() {
  const { workspaceId, connectionId } = Route.useParams()
  const { personalId } = Route.useRouteContext()
  const connection = useQuery(
    queryOptions.connections.inspect(connectionId, { personalId, workspaceId }),
  )
  const name = connectionAccessDenied(connection.error) ? undefined : connection.data?.name

  return (
    <DashboardBreadcrumbs
      parent={
        <Link to="/connections" activeOptions={{ exact: true }} search={{ workspace: workspaceId }}>
          Connections
        </Link>
      }
      current={name ?? 'Connection'}
    />
  )
}

function Screen() {
  const { connectionId } = Route.useParams()

  return <WorkspaceConnectionLayout key={connectionId} id={connectionId} />
}
