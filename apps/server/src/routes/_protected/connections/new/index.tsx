import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { z } from 'zod'
import { AddConnection } from '../../../../components/connections/add-connection'
import { workspaceChoices } from '../../../../components/workspaces/workspace-directory'
import { queryOptions } from '../../../../queries'
export const Route = createFileRoute('/_protected/connections/new/')({
  validateSearch: z.object({ workspace: z.uuid().optional() }),
  component: Screen,
})
function Screen() {
  const { personalWorkspace } = Route.useRouteContext()
  return (
    <main className="space-y-6">
      <Link to="/connections" className="text-sm text-muted-foreground hover:underline">
        ← Connections
      </Link>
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
  if (directory.error) {
    return <p role="alert">{directory.error.message}</p>
  }
  if (!directory.data) {
    return <p role="status">Loading Workspaces…</p>
  }
  const eligible = workspaceChoices(directory.data).filter((space) => space.role !== 'member')
  const selected = workspace
    ? eligible.find((space) => space.id === workspace)
    : eligible.length === 1
      ? eligible[0]
      : undefined
  return <AddConnection personalId={personalId} destinationId={selected?.id} />
}
