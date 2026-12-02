import { useQueries, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { accessibleWorkspaceData } from '../../lib/connection-workspace'
import { queryOptions } from '../../queries'
import { QueryError } from '../dashboard/query-state'
import { Badge } from '../ui/badge'
import { useWorkspaceFilter, WorkspaceFilter, workspaceChoices } from './workspace-directory'
export function ClientBots({ personalId }: { personalId: string }) {
  const directory = useQuery(queryOptions.workspaces.list(personalId))
  const data = accessibleWorkspaceData(directory)
  const spaces = data?.capabilities.bots
    ? workspaceChoices(data).filter((space) => space.role !== 'member')
    : []
  const { visible, control } = useWorkspaceFilter(spaces)
  const results = useQueries({
    queries: visible.map((space) => queryOptions.bots.list({ personalId, workspaceId: space.id })),
  })
  const feedback = directory.error && (
    <QueryError
      title="Workspaces could not be loaded"
      message={directory.error.message}
      onRetry={() => void directory.refetch()}
    />
  )

  if (!data) {
    return feedback || <p role="status">Loading Workspaces…</p>
  }
  if (!data.capabilities.bots) {
    return (
      <>
        {feedback}
        <p className="rounded-xl border p-5 text-sm text-muted-foreground">
          Bot accounts are unavailable on this installation.
        </p>
      </>
    )
  }
  return (
    <section className="space-y-4">
      {feedback}
      <WorkspaceFilter {...control} />
      {visible.map((space, i) => {
        const result = results[i]
        const bots = accessibleWorkspaceData(result)
        return (
          <section key={space.id} className="rounded-xl border bg-card p-4">
            <header className="flex items-center justify-between gap-3">
              <h2 className="font-semibold">{space.name}</h2>
              <Link
                to="/workspaces/$workspaceId/bots"
                params={{ workspaceId: space.id }}
                className="text-sm underline"
              >
                Manage Bots
              </Link>
            </header>
            {result?.error && (
              <QueryError
                title="Bots could not be loaded"
                message={result.error.message}
                onRetry={() => void result.refetch()}
              />
            )}
            {!bots ? (
              !result?.error && <p role="status">Loading Bots…</p>
            ) : bots.length ? (
              <ul className="mt-3 divide-y">
                {bots.map((bot) => (
                  <li key={bot.id}>
                    <Link
                      to="/workspaces/$workspaceId/bots/$botId"
                      params={{ workspaceId: space.id, botId: bot.id }}
                      className="flex items-center justify-between py-2 text-sm"
                    >
                      {bot.name}
                      <Badge variant="secondary">{space.name}</Badge>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">No Bots yet.</p>
            )}
          </section>
        )
      })}
    </section>
  )
}
