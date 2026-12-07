import { builtInPatchbayConnection } from '@patchbay/contracts'
import { useQueries, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { accessibleWorkspaceData } from '../../lib/connection-workspace'
import { queryOptions } from '../../queries'
import { PageHeading } from '../dashboard/page-heading'
import { EmptyState, LoadingRows, QueryError } from '../dashboard/query-state'
import { Icon } from '../icon'
import { PageMain } from '../page'
import { ProviderLogo } from '../provider-logo'
import { Badge } from '../ui/badge'
import { buttonVariants } from '../ui/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '../ui/input-group'
import type { WorkspaceChoice } from './workspace-directory'
import { getWorkspaceFilter, WorkspaceFilter, workspaceChoices } from './workspace-directory'

interface ConnectionListScope {
  personalId: string
  workspaceId: string | undefined
  onWorkspaceChange: (id: string | undefined) => void
}

export function AllConnections({
  personalId,
  workspaceId,
  onWorkspaceChange,
}: ConnectionListScope) {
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
        <ConnectionList
          personalId={personalId}
          workspaceId={workspaceId}
          onWorkspaceChange={onWorkspaceChange}
          spaces={workspaceChoices(data)}
        />
      ) : (
        !directory.error && <LoadingRows label="Loading Workspaces…" />
      )}
    </>
  )
}
function ConnectionList({
  personalId,
  spaces,
  workspaceId,
  onWorkspaceChange,
}: ConnectionListScope & { spaces: WorkspaceChoice[] }) {
  const [search, setSearch] = useState('')
  const query = search.trim().toLowerCase()
  const { name: patchbayName, connectionList } = builtInPatchbayConnection
  const showPatchbay =
    !workspaceId && `${patchbayName} Built-in ${connectionList.name}`.toLowerCase().includes(query)
  const {
    visible,
    selected: destination,
    control,
  } = getWorkspaceFilter(spaces, workspaceId, onWorkspaceChange)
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
        .includes(query),
    )
    .sort(
      (a, b) =>
        a.connection.name.localeCompare(b.connection.name) ||
        a.space.name.localeCompare(b.space.name),
    )
  const busy = results.some((result) => result.isPending)

  if (workspaceId && !destination) {
    return (
      <PageMain>
        <PageHeading title="Connections" />
        <QueryError title="Workspace unavailable" message="Choose another Workspace to continue." />
        <Link to="/connections" className={buttonVariants({ variant: 'outline' })}>
          Show all workspaces
        </Link>
      </PageMain>
    )
  }

  return (
    <PageMain>
      <PageHeading
        title="Connections"
        actions={
          destination?.role !== 'member' && (
            <Link
              className={buttonVariants()}
              to="/connections/new"
              search={{ workspace: destination?.id }}
            >
              <Icon name="plus" data-icon="inline-start" />
              Add Connection
            </Link>
          )
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        <InputGroup className="min-w-40 flex-1 sm:max-w-sm">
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
      {busy && <LoadingRows label="Loading Connections…" />}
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
      {showPatchbay || rows.length > 0 ? (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {showPatchbay && (
            <li>
              <Link
                to="/connections/patchbay"
                className="flex items-center gap-3 px-4 py-3 hover:bg-muted/60"
              >
                <ProviderLogo builtIn className="size-9" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{patchbayName}</span>
                  <code className="block truncate text-xs text-muted-foreground">
                    {connectionList.name}
                  </code>
                </span>
                <Badge variant="secondary">Built-in</Badge>
                <Icon name="chevronRight" className="size-4 text-muted-foreground" />
              </Link>
            </li>
          )}
          {rows.map(({ connection, space }) => {
            const description = [
              connection.name !== connection.providerName && connection.providerName,
              connection.paused && 'Paused',
              !connection.paused &&
                connection.restoreState &&
                connection.restoreState !== 'repaired' &&
                'Recovery required',
              space.kind === 'shared' &&
                !connection.hasMemberGrant &&
                'No tool grant for your account',
            ]
              .filter(Boolean)
              .join(' · ')
            return (
              <li key={connection.id}>
                <Link
                  to="/workspaces/$workspaceId/connections/$connectionId"
                  params={{ workspaceId: space.id, connectionId: connection.id }}
                  className="flex items-center gap-3 px-4 py-3 hover:bg-muted/60"
                >
                  <ProviderLogo
                    providerId={connection.bundledProviderId ?? undefined}
                    name={connection.name}
                    className="size-9"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{connection.name}</span>
                    {description && (
                      <span className="block truncate text-xs text-muted-foreground">
                        {description}
                      </span>
                    )}
                  </span>
                  <Badge variant="secondary" className="max-w-[40%] truncate">
                    {space.name}
                  </Badge>
                  <Icon name="chevronRight" className="size-4 text-muted-foreground" />
                </Link>
              </li>
            )
          })}
        </ul>
      ) : (
        !busy &&
        !results.some((result) => result.error) && (
          <EmptyState
            title={
              search
                ? 'No connections match your search.'
                : 'No connections in these workspaces yet.'
            }
          />
        )
      )}
    </PageMain>
  )
}
