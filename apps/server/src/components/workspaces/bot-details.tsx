import { useIsMutating, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useEffect } from 'react'
import { type ConnectionWorkspace, workspaceAccessDenied } from '../../lib/connection-workspace'
import { RequestResultError } from '../../lib/request-result'
import { alerts, modals } from '../../overlays'
import { queryOptions } from '../../queries'
import { DashboardTable } from '../dashboard/dashboard-table'
import { PageHeading } from '../dashboard/page-heading'
import { EmptyState, LoadingRows, QueryError } from '../dashboard/query-state'
import { Icon } from '../icon'
import { PageMain } from '../page'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { TableBody, TableCell, TableHead, TableRow } from '../ui/table'
import { BotTokensTable } from './bot-tokens-table'

export function BotDetails({
  botId,
  scope,
  workspaceName,
}: {
  botId: string
  scope: ConnectionWorkspace
  workspaceName: string
}) {
  const options = queryOptions.bots.inspect(botId, scope)
  const botQuery = useQuery(options)
  const delivering = useIsMutating({ mutationKey: options.queryKey, exact: true }) > 0
  const unavailable =
    workspaceAccessDenied(botQuery.error) ||
    (botQuery.error instanceof RequestResultError && botQuery.error.code === 'BOT_UNAVAILABLE')
  useEffect(() => {
    if (unavailable) {
      modals.popModal('revealBotToken')
      modals.popModal('manageBotToken')
      modals.popModal('editBot')
      alerts.popModal('deleteBot')
    }
  }, [unavailable])

  if (botQuery.isPending) {
    return <LoadingRows label="Loading Bot…" />
  }

  if (!botQuery.data || unavailable) {
    return (
      <QueryError
        title="Bot unavailable"
        message={botQuery.error?.message ?? 'Could not load the Bot.'}
      />
    )
  }

  const { id, name, resource, tokens } = botQuery.data

  return (
    <PageMain>
      <div className="space-y-2">
        <Link
          to="/clients"
          search={{ tab: 'bots', workspace: scope.workspaceId }}
          className="text-sm text-muted-foreground hover:underline"
        >
          Bots
        </Link>
        <PageHeading
          title={name}
          actions={
            <>
              <Button
                variant="outline"
                onClick={() => modals.pushModal('editBot', { scope, bot: { id, name } })}
              >
                <Icon name="pencil" data-icon="inline-start" />
                Edit Bot
              </Button>
              <Button
                variant="outline"
                onClick={() =>
                  alerts.pushModal('deleteBot', { scope, bot: { id, name }, fromDetails: true })
                }
              >
                <Icon name="trash" data-icon="inline-start" />
                Delete Bot
              </Button>
            </>
          }
        />
      </div>
      {botQuery.error && (
        <QueryError
          title="Bot details could not be refreshed"
          message={botQuery.error.message}
          onRetry={() => void botQuery.refetch()}
        />
      )}
      <DashboardTable aria-label="Bot details">
        <TableBody>
          <TableRow>
            <TableHead scope="row" className="w-1/4">
              Workspace
            </TableHead>
            <TableCell>
              <Badge variant="secondary">{workspaceName}</Badge>
            </TableCell>
          </TableRow>
          <TableRow>
            <TableHead scope="row">MCP URL</TableHead>
            <TableCell className="whitespace-normal">
              <code className="select-all break-all">{resource}</code>
            </TableCell>
          </TableRow>
          <TableRow>
            <TableHead scope="row">Authorization header</TableHead>
            <TableCell className="whitespace-normal">
              <code>Authorization: Bearer &lt;token&gt;</code>
            </TableCell>
          </TableRow>
          <TableRow>
            <TableHead scope="row">Tool access</TableHead>
            <TableCell className="whitespace-normal">
              Grant tools from the Access page of a{' '}
              <Link
                to="/connections"
                search={{ workspace: scope.workspaceId }}
                className="underline underline-offset-4"
              >
                Connection in this Workspace
              </Link>
              .
            </TableCell>
          </TableRow>
        </TableBody>
      </DashboardTable>
      <section aria-labelledby="bot-tokens-heading" className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="bot-tokens-heading" className="text-base font-semibold">
            Tokens
          </h2>
          <Button
            disabled={delivering}
            onClick={() => modals.pushModal('manageBotToken', { scope, botId })}
          >
            <Icon name="plus" data-icon="inline-start" />
            Create token
          </Button>
        </div>
        {tokens.length > 0 ? (
          <BotTokensTable tokens={tokens} scope={scope} botId={botId} delivering={delivering} />
        ) : (
          <EmptyState title="No tokens yet." icon="key" />
        )}
      </section>
    </PageMain>
  )
}
