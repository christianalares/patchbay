import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { workspaceAccessDenied } from '../../lib/connection-workspace'
import { alerts, modals } from '../../overlays'
import { type QueryOutput, queryOptions } from '../../queries'
import { DashboardTable } from '../dashboard/dashboard-table'
import { EmptyState, LoadingRows, QueryError } from '../dashboard/query-state'
import { Icon } from '../icon'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table'
import { useWorkspaceFilter, WorkspaceFilter } from '../workspaces/workspace-directory'
import { clientGrantWorkspaceLabel } from './client-grant-data'
import { PersonalClientLabel } from './personal-client-label'

type Authorization = QueryOutput['consumer']['personalAuthorizations']['items'][number]

const statusBadges = {
  active: { label: 'Authorized', variant: 'success' },
  inactive: { label: 'Inactive', variant: 'muted' },
  revoked: { label: 'Revoked', variant: 'destructive' },
} as const
const dayMs = 86_400_000

function AuthorizationExpiry({ expiresAt, now }: { expiresAt: string | null; now: number }) {
  if (expiresAt === null) {
    return <span className="text-muted-foreground">Up to 5 min</span>
  }

  const deadline = new Date(expiresAt)
  const daysLeft = Math.ceil((deadline.getTime() - now) / dayMs)
  const expiring = daysLeft >= 1 && daysLeft <= 7

  return (
    <div className={expiring ? 'text-destructive' : 'text-muted-foreground'}>
      <time dateTime={expiresAt} className={expiring ? 'font-semibold' : undefined}>
        {deadline.toLocaleDateString()}
      </time>
      {expiring && (
        <p className="text-xs">{daysLeft === 1 ? 'Within 1 day' : `In ${daysLeft} days`}</p>
      )}
    </div>
  )
}

function AuthorizationActions({ item, personalId }: { item: Authorization; personalId: string }) {
  if (item.status === 'inactive') {
    return null
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon-sm" />}
        aria-label={`Actions for ${item.label}`}
      >
        <Icon name="ellipsis" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {item.status === 'revoked' ? (
          <DropdownMenuItem
            variant="destructive"
            onClick={() => {
              alerts.pushModal('deletePersonalAuthorization', { personalId, item })
            }}
          >
            <Icon name="trash" />
            Delete
          </DropdownMenuItem>
        ) : (
          <>
            {item.workspaceAccess?.editable === false ? (
              <DropdownMenuItem
                render={
                  <Link
                    to="/clients/$authorizationId/access"
                    params={{ authorizationId: item.id }}
                  />
                }
              >
                <Icon name="pencil" />
                Edit
              </DropdownMenuItem>
            ) : (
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
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onClick={() => {
                alerts.pushModal('revokePersonalAuthorization', { personalId, item })
              }}
            >
              <Icon name="ban" />
              Revoke
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function PersonalClients({ personalId }: { personalId: string }) {
  const clients = useQuery(queryOptions.consumer.personalAuthorizations(personalId))
  const accessDenied = workspaceAccessDenied(clients.error)
  const data = accessDenied ? undefined : clients.data
  const now = Date.now()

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
            <Collapsible className="space-y-2">
              <DashboardTable aria-label="Client authorizations">
                <TableHeader>
                  <TableRow>
                    <TableHead>Client</TableHead>
                    <TableHead>Access in</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Authorized on</TableHead>
                    <TableHead>
                      <span className="inline-flex items-center gap-1">
                        Expires by
                        <CollapsibleTrigger
                          render={<Button variant="ghost" size="icon-xs" />}
                          aria-label="About client expiry"
                        >
                          <Icon name="info" />
                        </CollapsibleTrigger>
                      </span>
                    </TableHead>
                    <TableHead className="w-px">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((item) => {
                    const status = statusBadges[item.status]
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
                                  {clientGrantWorkspaceLabel(
                                    space.kind === 'personal' ? null : space.name,
                                  )}
                                </Badge>
                              ))}
                            </div>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant={status.variant}>{status.label}</Badge>
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          <time dateTime={item.createdAt}>
                            {new Date(item.createdAt).toLocaleDateString()}
                          </time>
                        </TableCell>
                        <TableCell>
                          {item.status === 'active' ? (
                            <AuthorizationExpiry expiresAt={item.expiresAt} now={now} />
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <AuthorizationActions personalId={personalId} item={item} />
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </DashboardTable>
              <CollapsibleContent className="max-w-lg rounded-lg border px-3 py-2 text-xs text-muted-foreground">
                These dates show the latest each authorization can last. Access that can be renewed
                may end sooner after 30 days without a refresh. Access without refresh lasts up to
                five minutes.
              </CollapsibleContent>
            </Collapsible>
          )}
        </>
      )}
    </section>
  )
}
