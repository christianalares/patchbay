import { useQueries, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { queryOptions } from '../../queries'
import { QueryError } from '../dashboard/query-state'
import { Badge } from '../ui/badge'
import { WorkspaceFilter, workspaceChoices } from './workspace-directory'
export function WorkspaceActivity({ personalId }: { personalId: string }) {
  const directory = useQuery(queryOptions.workspaces.list(personalId))
  const [filter, setFilter] = useState('')
  const spaces = directory.data && !directory.error ? workspaceChoices(directory.data) : []
  const selected = spaces.find((space) => space.id === filter)
  const visible = selected ? [selected] : spaces
  const queries = useQueries({
    queries: visible.map((space) =>
      queryOptions.activity.recent({ personalId, workspaceId: space.id }),
    ),
  })
  const rows = visible
    .flatMap((space, i) =>
      (queries[i]?.error ? [] : (queries[i]?.data ?? []))
        .filter((entry) => space.role !== 'member' || entry.own)
        .map((entry) => ({ ...entry, space })),
    )
    .sort((a, b) => b.at - a.at)
  const error = directory.error ?? queries.find((query) => query.error)?.error
  const pending = directory.isPending || queries.some((query) => query.isPending)
  return (
    <main className="space-y-5">
      <h1 className="text-3xl font-semibold tracking-tight">Activity</h1>
      <p className="text-sm text-muted-foreground">
        Recent provider tool calls since the server started. Up to 250 calls are kept across
        workspaces.
      </p>
      <WorkspaceFilter spaces={spaces} value={selected?.id ?? ''} onChange={setFilter} />
      {error && (
        <QueryError
          title="Activity could not be loaded"
          message={error.message}
          onRetry={() => {
            void directory.refetch()
            for (const query of queries) {
              void query.refetch()
            }
          }}
        />
      )}
      {pending && <p role="status">Loading activity…</p>}
      {rows.length > 0 ? (
        <ul className="divide-y rounded-xl border bg-card">
          {rows.map((entry) => (
            <li
              key={entry.id}
              className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm"
            >
              <span>
                <span className="font-medium">
                  {entry.connection} · {entry.tool}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {entry.own ? 'You' : entry.actor}
                  {entry.clientLabel ? ` · ${entry.clientLabel}` : ''} ·{' '}
                  <time dateTime={new Date(entry.at).toISOString()}>
                    {new Date(entry.at).toLocaleString()}
                  </time>
                </span>
              </span>
              <span className="flex gap-2">
                <Badge variant="secondary">{entry.space.name}</Badge>
                <Badge variant="outline">{entry.outcome}</Badge>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        !error &&
        !pending && (
          <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
            No recent tool calls in this view.
          </p>
        )
      )}
    </main>
  )
}
