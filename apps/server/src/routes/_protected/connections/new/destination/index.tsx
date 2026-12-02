import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Link, notFound } from '@tanstack/react-router'
import { z } from 'zod'
import { connectionAppSearch } from '../../../../../components/connections/connection-workspace'
import { QueryError } from '../../../../../components/dashboard/query-state'
import { Icon } from '../../../../../components/icon'
import { workspaceChoices } from '../../../../../components/workspaces/workspace-directory'
import { accessibleWorkspaceData } from '../../../../../lib/connection-workspace'
import { queryOptions } from '../../../../../queries'
export const Route = createFileRoute('/_protected/connections/new/destination/')({
  validateSearch: z.discriminatedUnion('kind', [
    connectionAppSearch.extend({ kind: z.literal('app') }),
    z.object({ kind: z.literal('mcp') }),
  ]),
  beforeLoad: ({ context }) => {
    if (!context.personalWorkspace) {
      throw notFound()
    }
    return { personalId: context.personalWorkspace.id }
  },
  component: Destination,
})
function Destination() {
  const { personalId } = Route.useRouteContext()
  const search = Route.useSearch()
  const directory = useQuery(queryOptions.workspaces.list(personalId))
  const data = accessibleWorkspaceData(directory)

  return (
    <main className="max-w-2xl space-y-5">
      <Link to="/connections/new" className="text-sm text-muted-foreground hover:underline">
        ← App library
      </Link>
      <h1 className="text-2xl font-semibold">Choose a workspace</h1>
      <p className="text-sm text-muted-foreground">Where should this Connection belong?</p>
      {directory.error && (
        <QueryError
          title="Workspaces could not be loaded"
          message={directory.error.message}
          onRetry={() => void directory.refetch()}
        />
      )}
      {!data ? (
        !directory.error && <p role="status">Loading Workspaces…</p>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {workspaceChoices(data)
            .filter((space) => space.role !== 'member')
            .map((space) => {
              const params = { workspaceId: space.id }
              const target =
                search.kind === 'mcp'
                  ? { to: '/workspaces/$workspaceId/connections/new/mcp' as const, params }
                  : {
                      to: '/workspaces/$workspaceId/connections/new/app' as const,
                      params,
                      search: {
                        origin: search.origin,
                        provider: search.provider,
                        setup: search.setup,
                      },
                    }
              return (
                <li key={space.id}>
                  <Link
                    {...target}
                    className="flex items-center justify-between p-4 text-sm font-medium hover:bg-muted"
                  >
                    {space.name}
                    <Icon name="chevronRight" className="size-4" />
                  </Link>
                </li>
              )
            })}
        </ul>
      )}
    </main>
  )
}
