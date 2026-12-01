import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { workspaceAccessDenied } from '../../lib/connection-workspace'
import { alerts } from '../../overlays'
import { queryOptions } from '../../queries'
import { ClientLabel } from '../dashboard/client-label'
import { EmptyState, LoadingRows, QueryError } from '../dashboard/query-state'
import { StatusBadge } from '../dashboard/status-badge'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table'
import { WorkspaceFilter } from '../workspaces/workspace-directory'
import { ClientWorkspaceAccess } from './client-workspace-access'

export function PersonalClients({ personalId }: { personalId: string }) {
  const clients = useQuery(queryOptions.consumer.personalAuthorizations(personalId))
  const accessDenied = workspaceAccessDenied(clients.error)
  const data = accessDenied ? undefined : clients.data

  const [filter, setFilter] = useState('')
  const choices = new Map(
    data?.items.flatMap(
      (item) => item.workspaceAccess?.workspaces.map((space) => [space.id, space] as const) ?? [],
    ),
  )
  const selected = choices.get(filter)
  const rows =
    data?.items.filter(
      (item) =>
        !selected ||
        item.workspaceAccess?.workspaces.some((space) => space.id === selected.id && space.enabled),
    ) ?? []

  return (
    <section className="min-w-0 space-y-5">
      {clients.isPending && <LoadingRows label="Loading Clients…" />}
      {clients.error && (
        <QueryError
          title={data ? 'Clients could not be refreshed' : 'Clients could not be loaded'}
          message={
            data
              ? 'Showing the last loaded settings. Retry to see any recent changes.'
              : clients.error.message
          }
          {...(!accessDenied && {
            onRetry: () => {
              void clients.refetch()
            },
          })}
        />
      )}
      {data && (
        <>
          <section aria-label="MCP URL" className="space-y-2">
            <h2 className="text-sm font-medium">MCP URL</h2>
            <code className="block select-all break-all rounded-md border bg-muted px-3 py-2 text-sm">
              {data.resource}
            </code>
          </section>
          {choices.size > 0 && (
            <WorkspaceFilter
              spaces={[...choices.values()]}
              value={selected?.id ?? ''}
              onChange={setFilter}
            />
          )}
          {data.items.length === 0 ? (
            <EmptyState
              title="No client authorizations yet"
              description="Add the MCP URL to your client and approve its request in your browser."
              icon="terminal"
            />
          ) : !rows.length ? (
            <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">
              No clients have this workspace enabled.
            </p>
          ) : (
            <div className="rounded-xl border bg-card">
              <Table aria-label="Client authorizations">
                <TableHeader>
                  <TableRow>
                    <TableHead>Client</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Authorized on</TableHead>
                    <TableHead>
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((item) => {
                    const authorized = item.status === 'active'

                    return (
                      <TableRow key={item.id}>
                        <TableCell className="whitespace-normal">
                          <ClientLabel label={item.label} />
                          {item.workspaceAccess && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {item.workspaceAccess.workspaces
                                .filter((space) => space.enabled)
                                .map((space) => (
                                  <Badge key={space.id} variant="secondary">
                                    {space.name}
                                  </Badge>
                                ))}
                            </div>
                          )}
                          {item.workspaceAccess && (
                            <ClientWorkspaceAccess
                              personalId={personalId}
                              authorizationId={item.id}
                              access={item.workspaceAccess}
                            />
                          )}
                        </TableCell>
                        <TableCell>
                          <StatusBadge tone={authorized ? 'success' : 'muted'}>
                            {authorized ? 'Authorized' : 'Inactive'}
                          </StatusBadge>
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          <time dateTime={item.createdAt}>
                            {new Date(item.createdAt).toLocaleDateString()}
                          </time>
                        </TableCell>
                        <TableCell className="text-right">
                          {authorized && (
                            <Button
                              variant="outline"
                              onClick={() => {
                                alerts.pushModal('revokePersonalAuthorization', {
                                  personalId,
                                  item,
                                })
                              }}
                            >
                              Revoke authorization
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </>
      )}
    </section>
  )
}
