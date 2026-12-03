import { useMutation } from '@tanstack/react-query'
import { useRef } from 'react'
import { mutationOptions } from '../../mutations'
import { alerts } from '../../overlays'
import type { QueryOutput } from '../../queries'
import { Icon } from '../icon'
import {
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog'

export function DeletePersonalAuthorization({
  personalId,
  item,
}: {
  personalId: string
  item: Pick<QueryOutput['consumer']['personalAuthorizations']['items'][number], 'id' | 'label'>
}) {
  const remove = useMutation(mutationOptions.consumer.deletePersonalAuthorization())
  const cancel = useRef<HTMLButtonElement>(null)

  return (
    <AlertDialogContent initialFocus={cancel}>
      <AlertDialogCancel
        variant="ghost"
        size="icon-sm"
        className="absolute top-4 right-4"
        aria-label="Close dialog"
        disabled={remove.isPending}
      >
        <Icon name="close" />
      </AlertDialogCancel>
      <AlertDialogHeader className="px-8 sm:pl-0">
        <AlertDialogTitle>Delete revoked client?</AlertDialogTitle>
        <AlertDialogDescription>Remove {item.label} from My clients.</AlertDialogDescription>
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
              { personalId, authorizationId: item.id },
              { onSuccess: () => alerts.popModal() },
            )
          }}
        >
          {remove.isPending ? 'Deleting…' : 'Delete client entry'}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  )
}
