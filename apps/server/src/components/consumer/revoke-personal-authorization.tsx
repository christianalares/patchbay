import { useMutation } from '@tanstack/react-query'
import { useRef } from 'react'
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

export function RevokePersonalAuthorization({
  personalId,
  item,
}: {
  personalId: string
  item: QueryOutput['consumer']['personalAuthorizations']['items'][number]
}) {
  const revoke = useMutation(mutationOptions.consumer.revokePersonalAuthorization(personalId))
  const cancel = useRef<HTMLButtonElement>(null)

  return (
    <AlertDialogContent initialFocus={cancel}>
      <AlertDialogHeader>
        <AlertDialogTitle>Revoke Client Authorization?</AlertDialogTitle>
        <AlertDialogDescription>
          {item.label} will need your approval to connect again. Work already sent to a provider can
          finish.
        </AlertDialogDescription>
      </AlertDialogHeader>
      {revoke.error && <p role="alert">{revoke.error.message}</p>}
      <AlertDialogFooter>
        <AlertDialogCancel ref={cancel} disabled={revoke.isPending}>
          Cancel
        </AlertDialogCancel>
        <AlertDialogAction
          variant="destructive"
          disabled={revoke.isPending}
          onClick={() => {
            revoke.mutate({ authorizationId: item.id }, { onSuccess: () => alerts.popModal() })
          }}
        >
          {revoke.isPending ? 'Revoking…' : 'Confirm revocation'}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  )
}
