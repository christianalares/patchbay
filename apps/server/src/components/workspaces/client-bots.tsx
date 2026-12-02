import { useMutation, useQueries, useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import {
  accessibleWorkspaceData,
  type ConnectionWorkspace,
  workspaceAccessDenied,
} from '../../lib/connection-workspace'
import { mutationOptions } from '../../mutations'
import { queryOptions } from '../../queries'
import { EmptyState, LoadingRows, QueryError } from '../dashboard/query-state'
import { BotNameForm } from '../forms/bot-name-form'
import { Icon } from '../icon'
import { Badge } from '../ui/badge'
import { Button, buttonVariants } from '../ui/button'
import { getWorkspaceFilter, WorkspaceFilter, workspaceChoices } from './workspace-directory'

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
  const spaces = data?.capabilities.bots
    ? workspaceChoices(data).filter((space) => space.role !== 'member')
    : []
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
              {!selected && (
                <Link
                  to="/clients"
                  search={{ tab: 'bots', workspace: space.id }}
                  className={buttonVariants({ variant: 'outline', size: 'sm' })}
                >
                  <Icon name="plus" data-icon="inline-start" />
                  Create Bot
                </Link>
              )}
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
            {selected && bots && (
              <CreateWorkspaceBot scope={{ personalId, workspaceId: space.id }} />
            )}
          </section>
        )
      })}
    </section>
  )
}

function CreateWorkspaceBot({ scope }: { scope: ConnectionWorkspace }) {
  const navigate = useNavigate()
  const create = useMutation(mutationOptions.bots.create(scope))

  if (create.error && workspaceAccessDenied(create.error)) {
    return <QueryError title="Bots unavailable" message={create.error.message} />
  }

  return (
    <div className="mt-4 space-y-3 border-t pt-4">
      <BotNameForm
        id="new-bot"
        pending={create.isPending}
        error={create.error?.message}
        onSubmit={(input) => {
          create.mutate(input, {
            onSuccess: ({ id }) => {
              void navigate({
                to: '/workspaces/$workspaceId/bots/$botId',
                params: { workspaceId: scope.workspaceId, botId: id },
              })
            },
          })
        }}
      />
      <Button type="submit" form="new-bot" disabled={create.isPending}>
        {create.isPending ? 'Creating…' : 'Create Bot'}
      </Button>
    </div>
  )
}
