import { useMutation } from '@tanstack/react-query'
import { useRef } from 'react'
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

export function DeleteBotToken({
  scope,
  botId,
  token,
}: {
  scope: ConnectionWorkspace
  botId: string
  token: Pick<QueryOutput['bots']['inspect']['tokens'][number], 'id' | 'name'>
}) {
  const remove = useMutation(mutationOptions.bots.deleteRevoked(scope))
  const cancel = useRef<HTMLButtonElement>(null)

  return (
    <AlertDialogContent initialFocus={cancel}>
      <AlertDialogHeader>
        <AlertDialogTitle>Delete revoked token?</AlertDialogTitle>
        <AlertDialogDescription>
          Permanently remove {token.name} from this Bot’s token list.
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
              { botId, tokenId: token.id },
              { onSuccess: () => alerts.popModal('deleteBotToken') },
            )
          }}
        >
          {remove.isPending ? 'Deleting…' : 'Delete token'}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  )
}
