import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { z } from 'zod'
import { AddConnection } from '../../../../components/connections/add-connection'
import { DashboardBreadcrumbs } from '../../../../components/dashboard/dashboard-breadcrumbs'
import { QueryError } from '../../../../components/dashboard/query-state'
import { workspaceChoices } from '../../../../components/workspaces/workspace-directory'
import { accessibleWorkspaceData } from '../../../../lib/connection-workspace'
import { queryOptions } from '../../../../queries'
export const Route = createFileRoute('/_protected/connections/new/')({
  staticData: { headerBreadcrumbs: AddConnectionBreadcrumbs },
  validateSearch: z.object({ workspace: z.uuid().optional() }),
  component: Screen,
})

function AddConnectionBreadcrumbs() {
  const { workspace } = Route.useSearch()

  return (
    <DashboardBreadcrumbs
      parent={
        <Link to="/connections" activeOptions={{ exact: true }} search={{ workspace }}>
          Connections
        </Link>
      }
      current="Add Connection"
    />
  )
}

function Screen() {
  const { personalWorkspace } = Route.useRouteContext()

  return (
    <main className="space-y-6">
      {personalWorkspace ? (
        <WorkspaceLibrary personalId={personalWorkspace.id} />
      ) : (
        <AddConnection />
      )}
    </main>
  )
}
function WorkspaceLibrary({ personalId }: { personalId: string }) {
  const directory = useQuery(queryOptions.workspaces.list(personalId))
  const { workspace } = Route.useSearch()
  const data = accessibleWorkspaceData(directory)
  const eligible = data ? workspaceChoices(data).filter((space) => space.role !== 'member') : []
  const selected = workspace
    ? eligible.find((space) => space.id === workspace)
    : eligible.length === 1
      ? eligible[0]
      : undefined
  return (
    <>
      {directory.error && (
        <QueryError
          title="Workspaces could not be loaded"
          message={directory.error.message}
          onRetry={() => void directory.refetch()}
        />
      )}
      {data ? (
        <AddConnection personalId={personalId} destinationId={selected?.id} />
      ) : (
        !directory.error && <p role="status">Loading Workspaces…</p>
      )}
    </>
  )
}
