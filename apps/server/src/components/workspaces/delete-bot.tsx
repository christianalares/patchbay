import { useMutation } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import type { ConnectionWorkspace } from '../../lib/connection-workspace'
import { mutationOptions } from '../../mutations'
import { alerts } from '../../overlays'
import type { QueryOutput } from '../../queries'
import {
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog'

export function DeleteBot({
  scope,
  bot,
  fromDetails = false,
}: {
  scope: ConnectionWorkspace
  bot: QueryOutput['bots']['list'][number]
  fromDetails?: boolean
}) {
  const router = useRouter()
  const remove = useMutation(mutationOptions.bots.remove(scope))
  const cancel = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    return router.subscribe('onBeforeNavigate', ({ hrefChanged }) => {
      if (hrefChanged) {
        alerts.popModal('deleteBot')
      }
    })
  }, [router])

  return (
    <AlertDialogContent initialFocus={cancel}>
      <AlertDialogHeader>
        <AlertDialogTitle>Delete Bot?</AlertDialogTitle>
        <AlertDialogDescription>
          Permanently delete {bot.name}, its tokens, and its tool grants.
        </AlertDialogDescription>
      </AlertDialogHeader>
      {remove.error && <p role="alert">{remove.error.message}</p>}
      <AlertDialogFooter>
        <AlertDialogCancel ref={cancel} disabled={remove.isPending}>
          Cancel
        </AlertDialogCancel>
        <AlertDialogAction
          variant="destructive"
          disabled={remove.isPending}
          onClick={() => {
            remove.mutate(
              { botId: bot.id },
              {
                onSuccess: () => {
                  alerts.popModal('deleteBot')
                  if (fromDetails) {
                    void router.navigate({
                      to: '/clients',
                      search: { tab: 'bots', workspace: scope.workspaceId },
                      replace: true,
                    })
                  }
                },
              },
            )
          }}
        >
          {remove.isPending ? 'Deleting…' : 'Delete Bot'}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  )
}
