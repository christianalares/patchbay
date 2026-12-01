import { useMutation, useQuery } from '@tanstack/react-query'
import { createFileRoute, Link, notFound, useNavigate } from '@tanstack/react-router'
import { QueryError } from '../../../../../components/dashboard/query-state'
import { BotNameForm } from '../../../../../components/forms/bot-name-form'
import { Button } from '../../../../../components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '../../../../../components/ui/card'
import {
  type ConnectionWorkspace,
  workspaceAccessDenied,
} from '../../../../../lib/connection-workspace'
import { mutationOptions } from '../../../../../mutations'
import { queryOptions } from '../../../../../queries'

export const Route = createFileRoute('/_protected/workspaces/$workspaceId/bots/')({
  beforeLoad: ({ context }) => {
    if (!context.selectedWorkspace.capabilities.bots) {
      throw notFound()
    }
  },
  component: Screen,
})

function Screen() {
  const { personalId, selectedWorkspace } = Route.useRouteContext()

  if (selectedWorkspace.kind === 'shared' && selectedWorkspace.role === 'member') {
    return <p role="alert">Workspace Owners and Admins manage Shared Bots.</p>
  }

  const scope = { personalId, workspaceId: selectedWorkspace.id }

  return <WorkspaceBots key={`${personalId}:${scope.workspaceId}`} scope={scope} />
}

function WorkspaceBots({ scope }: { scope: ConnectionWorkspace }) {
  const navigate = useNavigate()
  const botsQuery = useQuery(queryOptions.bots.list(scope))
  const createBotMutation = useMutation(mutationOptions.bots.create(scope))

  if (botsQuery.isPending) {
    return <p role="status">Loading Bots…</p>
  }

  if (
    !botsQuery.data ||
    workspaceAccessDenied(botsQuery.error) ||
    workspaceAccessDenied(createBotMutation.error)
  ) {
    return (
      <QueryError
        title="Bots unavailable"
        message={
          botsQuery.error?.message ?? createBotMutation.error?.message ?? 'Could not load Bots.'
        }
      />
    )
  }

  return (
    <main className="space-y-5">
      <Link to="/workspaces/$workspaceId" params={scope} className="text-sm underline">
        Workspace
      </Link>
      <h1 className="text-2xl font-semibold">Bots</h1>
      {botsQuery.error && <p role="alert">{botsQuery.error.message}</p>}
      {botsQuery.data.length ? (
        <ul className="divide-y rounded-lg border bg-card">
          {botsQuery.data.map((bot) => {
            return (
              <li key={bot.id}>
                <Link
                  to="/workspaces/$workspaceId/bots/$botId"
                  params={{ workspaceId: scope.workspaceId, botId: bot.id }}
                  className="block p-4 text-sm font-medium underline"
                >
                  {bot.name}
                </Link>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">This Workspace has no Bots yet.</p>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Create a Bot</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <BotNameForm
            id="new-bot"
            pending={createBotMutation.isPending}
            error={createBotMutation.error?.message}
            onSubmit={(input) => {
              return createBotMutation.mutate(input, {
                onSuccess: ({ id }) => {
                  void navigate({
                    to: '/workspaces/$workspaceId/bots/$botId',
                    params: { workspaceId: scope.workspaceId, botId: id },
                  })
                },
              })
            }}
          />
          <Button type="submit" form="new-bot" disabled={createBotMutation.isPending}>
            {createBotMutation.isPending ? 'Creating…' : 'Create Bot'}
          </Button>
        </CardContent>
      </Card>
    </main>
  )
}
