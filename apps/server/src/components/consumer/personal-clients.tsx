import { useQuery } from '@tanstack/react-query'
import { workspaceAccessDenied } from '../../lib/connection-workspace'
import { alerts, modals } from '../../overlays'
import { queryOptions } from '../../queries'
import { DashboardTable } from '../dashboard/dashboard-table'
import { EmptyState, LoadingRows, QueryError } from '../dashboard/query-state'
import { Icon } from '../icon'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table'
import { useWorkspaceFilter, WorkspaceFilter } from '../workspaces/workspace-directory'
import { PersonalClientLabel } from './personal-client-label'

export function PersonalClients({ personalId }: { personalId: string }) {
  const clients = useQuery(queryOptions.consumer.personalAuthorizations(personalId))
  const accessDenied = workspaceAccessDenied(clients.error)
  const data = accessDenied ? undefined : clients.data

  const choices = new Map(
    data?.items.flatMap(
      (item) => item.workspaceAccess?.workspaces.map((space) => [space.id, space] as const) ?? [],
    ),
  )
  const { selected, control } = useWorkspaceFilter([...choices.values()])
  const rows =
    data?.items.filter(
      (item) =>
        !selected ||
        item.workspaceAccess?.workspaces.some((space) => space.enabled && space.id === selected.id),
    ) ?? []

  return (
    <section className="min-w-0 space-y-4">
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
          {choices.size > 0 && <WorkspaceFilter {...control} />}
          {data.items.length === 0 ? (
            <EmptyState
              title="No client authorizations yet"
              description="Add the MCP URL to your client and approve its request in your browser."
              icon="terminal"
            />
          ) : !rows.length ? (
            <EmptyState title="No clients have this workspace enabled." icon="terminal" />
          ) : (
            <DashboardTable aria-label="Client authorizations">
              <TableHeader>
                <TableRow>
                  <TableHead>Client</TableHead>
                  <TableHead>Workspaces</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Authorized on</TableHead>
                  <TableHead className="w-px">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((item) => {
                  const authorized = item.status === 'active'
                  const workspaces = item.workspaceAccess?.workspaces.filter(
                    (space) => space.enabled,
                  )

                  return (
                    <TableRow key={item.id}>
                      <TableCell>
                        <PersonalClientLabel personalId={personalId} authorization={item} />
                      </TableCell>
                      <TableCell>
                        {workspaces?.length ? (
                          <div className="flex max-w-sm flex-wrap gap-1">
                            {workspaces.map((space) => (
                              <Badge key={space.id} variant="secondary">
                                {space.name}
                              </Badge>
                            ))}
                          </div>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant={authorized ? 'success' : 'muted'}>
                          {authorized ? 'Authorized' : 'Inactive'}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        <time dateTime={item.createdAt}>
                          {new Date(item.createdAt).toLocaleDateString()}
                        </time>
                      </TableCell>
                      <TableCell className="text-right">
                        {authorized && (
                          <DropdownMenu>
                            <DropdownMenuTrigger
                              render={<Button variant="ghost" size="icon-sm" />}
                              aria-label={`Actions for ${item.label}`}
                            >
                              <Icon name="ellipsis" />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem
                                onClick={() => {
                                  modals.pushModal('editPersonalAuthorization', {
                                    personalId,
                                    authorizationId: item.id,
                                  })
                                }}
                              >
                                <Icon name="pencil" />
                                Edit
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                variant="destructive"
                                onClick={() => {
                                  alerts.pushModal('revokePersonalAuthorization', {
                                    personalId,
                                    item,
                                  })
                                }}
                              >
                                <Icon name="ban" />
                                Revoke
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </DashboardTable>
          )}
        </>
      )}
    </section>
  )
}
