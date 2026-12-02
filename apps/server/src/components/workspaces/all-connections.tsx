import { useQueries, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { accessibleWorkspaceData } from '../../lib/connection-workspace'
import { queryOptions } from '../../queries'
import { QueryError } from '../dashboard/query-state'
import { Icon } from '../icon'
import { ProviderLogo } from '../provider-logo'
import { Badge } from '../ui/badge'
import { buttonVariants } from '../ui/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '../ui/input-group'
import type { WorkspaceChoice } from './workspace-directory'
import { useWorkspaceFilter, WorkspaceFilter, workspaceChoices } from './workspace-directory'

export function AllConnections({ personalId }: { personalId: string }) {
  const directory = useQuery(queryOptions.workspaces.list(personalId))
  const data = accessibleWorkspaceData(directory)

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
        <ConnectionList personalId={personalId} spaces={workspaceChoices(data)} />
      ) : (
        !directory.error && <p role="status">Loading Workspaces…</p>
      )}
    </>
  )
}
function ConnectionList({ personalId, spaces }: { personalId: string; spaces: WorkspaceChoice[] }) {
  const [search, setSearch] = useState('')
  const { visible, selected, control } = useWorkspaceFilter(spaces)
  const destination = selected.length === 1 ? selected[0] : undefined
  const results = useQueries({
    queries: visible.map((space) =>
      queryOptions.connections.list({ personalId, workspaceId: space.id }),
    ),
  })
  const rows = visible
    .flatMap((space, index) => {
      const result = results[index]
      return (accessibleWorkspaceData(result) ?? []).map((connection) => {
        return { connection, space }
      })
    })
    .filter(({ connection, space }) =>
      [connection.name, connection.providerName, space.name]
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
    )
    .sort(
      (a, b) =>
        a.connection.name.localeCompare(b.connection.name) ||
        a.space.name.localeCompare(b.space.name),
    )
  const busy = results.some((result) => result.isPending)
  return (
    <main className="space-y-6">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">Connections</h1>
        {(!selected.length || selected.some((space) => space.role !== 'member')) && (
          <Link
            className={buttonVariants({ size: 'lg' })}
            to="/connections/new"
            search={{ workspace: destination?.id }}
          >
            <Icon name="plus" />
            Add Connection
          </Link>
        )}
      </header>
      <div className="flex flex-wrap items-center gap-3">
        <InputGroup size="lg" className="min-w-40 flex-1 sm:max-w-sm">
          <InputGroupAddon>
            <Icon name="search" />
          </InputGroupAddon>
          <InputGroupInput
            aria-label="Search connections"
            placeholder="Search connections…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </InputGroup>
        <WorkspaceFilter {...control} />
      </div>
      {busy && <p role="status">Loading Connections…</p>}
      {results.map(
        (result, index) =>
          result.error && (
            <QueryError
              key={visible[index]?.id}
              title={`Could not load ${visible[index]?.name}`}
              message={result.error.message}
              onRetry={() => void result.refetch()}
            />
          ),
      )}
      {rows.length > 0 ? (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {rows.map(({ connection, space }) => (
            <li key={connection.id}>
              <Link
                to="/workspaces/$workspaceId/connections/$connectionId"
                params={{ workspaceId: space.id, connectionId: connection.id }}
                className="flex items-center gap-3 px-4 py-3 hover:bg-muted/60"
              >
                <ProviderLogo
                  providerId={
                    connection.catalog?.applied.origin === 'bundled'
                      ? connection.catalog.applied.providerId
                      : undefined
                  }
                  name={connection.name}
                  className="size-9"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{connection.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {connection.providerName}
                    {connection.paused ? ' · Paused' : ''}
                    {space.kind === 'shared' && !connection.hasMemberGrant
                      ? ' · No tool access'
                      : ''}
                  </span>
                </span>
                <Badge variant="secondary" className="max-w-[40%] truncate">
                  {space.name}
                </Badge>
                <Icon name="chevronRight" className="size-4 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        !busy &&
        !results.some((result) => result.error) && (
          <p className="rounded-xl border border-dashed p-9 text-center text-sm text-muted-foreground">
            {search
              ? 'No connections match your search.'
              : 'No connections in these workspaces yet.'}
          </p>
        )
      )}
    </main>
  )
}
