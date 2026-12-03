import { useQueries, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { accessibleWorkspaceData } from '../../lib/connection-workspace'
import { alerts, modals } from '../../overlays'
import { queryOptions } from '../../queries'
import { DashboardTable } from '../dashboard/dashboard-table'
import { EmptyState, LoadingRows, QueryError } from '../dashboard/query-state'
import { Icon } from '../icon'
import { Badge } from '../ui/badge'
import { Button, buttonVariants } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table'
import { botWorkspaceChoices, getWorkspaceFilter, WorkspaceFilter } from './workspace-directory'

export function ClientBots({
  personalId,
  workspaceId,
  onWorkspaceChange,
}: {
  personalId: string
  workspaceId: string | undefined
  onWorkspaceChange: (id: string | undefined) => void
}) {
  const directory = useQuery(queryOptions.workspaces.list(personalId))
  const data = accessibleWorkspaceData(directory)
  const spaces = botWorkspaceChoices(data)
  const { visible, selected, control } = getWorkspaceFilter(spaces, workspaceId, onWorkspaceChange)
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
    return feedback || <LoadingRows label="Loading Workspaces…" />
  }

  if (!data.capabilities.bots) {
    return (
      <section className="space-y-4">
        {feedback}
        <EmptyState title="Bot accounts are unavailable on this installation." icon="terminal" />
      </section>
    )
  }

  if (workspaceId && !selected) {
    return (
      <section className="space-y-4">
        <QueryError
          title="Workspace Bots unavailable"
          message="Workspace Owners and Admins manage Shared Bots."
        />
        <Link
          to="/clients"
          search={{ tab: 'bots' }}
          className={buttonVariants({ variant: 'outline' })}
        >
          Show all workspaces
        </Link>
      </section>
    )
  }

  const workspaceResults = visible.map((space, index) => {
    const result = results[index]

    return { space, result, bots: accessibleWorkspaceData(result) }
  })
  const rows = workspaceResults.flatMap(({ space, bots }) => {
    return (bots ?? []).map((bot) => ({ space, bot }))
  })
  const pending = results.some((result) => result.isPending)
  const failed = results.some((result) => result.error)

  return (
    <section className="min-w-0 space-y-4">
      {feedback}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <WorkspaceFilter {...control} />
        <Button
          onClick={() => {
            modals.pushModal('createBot', { personalId, initialWorkspaceId: selected?.id })
          }}
        >
          <Icon name="plus" data-icon="inline-start" />
          Create Bot
        </Button>
      </div>
      {workspaceResults.map(
        ({ space, result }) =>
          result?.error && (
            <QueryError
              key={space.id}
              title={`Could not load Bots in ${space.name}`}
              message={result.error.message}
              onRetry={() => void result.refetch()}
            />
          ),
      )}
      {pending && <LoadingRows label="Loading Bots…" />}
      {rows.length > 0 && (
        <DashboardTable aria-label="Bots">
          <TableHeader>
            <TableRow>
              <TableHead className="w-1/2">Bot</TableHead>
              <TableHead>Workspace</TableHead>
              <TableHead className="w-px">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ space, bot }) => (
              <TableRow key={bot.id}>
                <TableCell>
                  <Link
                    to="/workspaces/$workspaceId/bots/$botId"
                    params={{ workspaceId: space.id, botId: bot.id }}
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {bot.name}
                  </Link>
                </TableCell>
                <TableCell>
                  <Badge variant="secondary">{space.name}</Badge>
                </TableCell>
                <TableCell className="text-right">
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={<Button variant="ghost" size="icon-sm" />}
                      aria-label={`Actions for ${bot.name}`}
                    >
                      <Icon name="ellipsis" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-max whitespace-nowrap">
                      <DropdownMenuItem
                        onClick={() => {
                          modals.pushModal('editBot', {
                            scope: { personalId, workspaceId: space.id },
                            bot,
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
                          alerts.pushModal('deleteBot', {
                            scope: { personalId, workspaceId: space.id },
                            bot,
                          })
                        }}
                      >
                        <Icon name="trash" />
                        Delete Bot
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </DashboardTable>
      )}
      {!pending && !failed && rows.length === 0 && (
        <EmptyState title="No Bots yet." icon="terminal" />
      )}
    </section>
  )
}
