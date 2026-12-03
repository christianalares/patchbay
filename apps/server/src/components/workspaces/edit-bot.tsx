import { useMutation, useQuery } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { useId } from 'react'
import { accessibleWorkspaceData, type ConnectionWorkspace } from '../../lib/connection-workspace'
import { mutationOptions } from '../../mutations'
import { modals } from '../../overlays'
import { type QueryOutput, queryOptions } from '../../queries'
import { LoadingRows, QueryError } from '../dashboard/query-state'
import { BotForm } from '../forms/bot-form'
import { Button } from '../ui/button'
import { DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog'
import { useDismissBotModalOnNavigation } from './use-dismiss-bot-modal-on-navigation'
import { botWorkspaceChoices } from './workspace-directory'

export function EditBot({
  scope,
  bot,
}: {
  scope: ConnectionWorkspace
  bot: QueryOutput['bots']['list'][number]
}) {
  const formId = useId()
  const router = useRouter()
  const directory = useQuery(queryOptions.workspaces.list(scope.personalId))
  const workspaces = botWorkspaceChoices(accessibleWorkspaceData(directory))
  const update = useMutation(mutationOptions.bots.update(scope))
  useDismissBotModalOnNavigation('editBot')

  return (
    <DialogContent showCloseButton={!update.isPending}>
      <DialogHeader>
        <DialogTitle>Edit Bot</DialogTitle>
      </DialogHeader>
      {directory.error && (
        <QueryError
          title="Workspaces could not be loaded"
          message={directory.error.message}
          onRetry={() => void directory.refetch()}
        />
      )}
      {workspaces.length > 0 ? (
        <BotForm
          id={formId}
          initialName={bot.name}
          defaultWorkspaceId={scope.workspaceId}
          sourceWorkspaceId={scope.workspaceId}
          workspaces={workspaces}
          pending={update.isPending}
          error={update.error?.message}
          onSubmit={(input) => {
            update.mutate(
              { ...input, botId: bot.id },
              {
                onSuccess: ({ id, workspaceId }) => {
                  modals.popModal('editBot')
                  if (workspaceId !== scope.workspaceId) {
                    void router.navigate({
                      to: '/workspaces/$workspaceId/bots/$botId',
                      params: { workspaceId, botId: id },
                    })
                  }
                },
              },
            )
          }}
        />
      ) : directory.isPending ? (
        <LoadingRows label="Loading Workspaces…" />
      ) : (
        !directory.error && <p>No workspaces are available for editing this Bot.</p>
      )}
      <DialogFooter>
        <DialogClose render={<Button variant="outline" disabled={update.isPending} />}>
          Cancel
        </DialogClose>
        <Button type="submit" form={formId} disabled={update.isPending || workspaces.length === 0}>
          {update.isPending ? 'Saving…' : 'Save changes'}
        </Button>
      </DialogFooter>
    </DialogContent>
  )
}
