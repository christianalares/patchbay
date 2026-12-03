import { useMutation, useQuery } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { useEffect, useId } from 'react'
import { accessibleWorkspaceData } from '../../lib/connection-workspace'
import { mutationOptions } from '../../mutations'
import { modals } from '../../overlays'
import { queryOptions } from '../../queries'
import { LoadingRows, QueryError } from '../dashboard/query-state'
import { BotCreateForm } from '../forms/bot-create-form'
import { Button } from '../ui/button'
import { DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog'
import { botWorkspaceChoices } from './workspace-directory'

export function CreateBot({
  personalId,
  initialWorkspaceId,
}: {
  personalId: string
  initialWorkspaceId: string | undefined
}) {
  const formId = useId()
  const router = useRouter()
  const directory = useQuery(queryOptions.workspaces.list(personalId))
  const workspaces = botWorkspaceChoices(accessibleWorkspaceData(directory))
  const defaultWorkspaceId =
    initialWorkspaceId ?? (workspaces.length === 1 ? workspaces[0]?.id : undefined)
  const create = useMutation(mutationOptions.bots.create(personalId))

  useEffect(() => {
    return router.subscribe('onBeforeNavigate', ({ hrefChanged }) => {
      if (hrefChanged) {
        modals.popModal('createBot')
      }
    })
  }, [router])

  return (
    <DialogContent showCloseButton={!create.isPending}>
      <DialogHeader>
        <DialogTitle>Create Bot</DialogTitle>
      </DialogHeader>
      {directory.error && (
        <QueryError
          title="Workspaces could not be loaded"
          message={directory.error.message}
          onRetry={() => void directory.refetch()}
        />
      )}
      {workspaces.length > 0 ? (
        <BotCreateForm
          id={formId}
          workspaces={workspaces}
          defaultWorkspaceId={defaultWorkspaceId}
          pending={create.isPending}
          error={create.error?.message}
          onSubmit={(input) => {
            create.mutate(input, {
              onSuccess: ({ id }, { workspaceId }) => {
                modals.popModal('createBot')
                void router.navigate({
                  to: '/workspaces/$workspaceId/bots/$botId',
                  params: { workspaceId, botId: id },
                })
              },
            })
          }}
        />
      ) : directory.isPending ? (
        <LoadingRows label="Loading Workspaces…" />
      ) : (
        !directory.error && <p>No workspaces are available for creating a Bot.</p>
      )}
      <DialogFooter>
        <DialogClose render={<Button variant="outline" disabled={create.isPending} />}>
          Cancel
        </DialogClose>
        <Button type="submit" form={formId} disabled={create.isPending || workspaces.length === 0}>
          {create.isPending ? 'Creating…' : 'Create Bot'}
        </Button>
      </DialogFooter>
    </DialogContent>
  )
}
