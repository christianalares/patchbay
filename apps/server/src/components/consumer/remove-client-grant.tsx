import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef } from 'react'
import { mutationOptions } from '../../mutations'
import { alerts } from '../../overlays'
import { queryOptions } from '../../queries'
import {
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog'
import type { ClientGrantTarget } from './client-grant-data'

export function RemoveClientGrant({
  target,
  authorizationId,
  clientName,
  connectionId,
  connectionName,
  revision,
  toolIds,
  unavailableOnly,
}: {
  target: ClientGrantTarget
  authorizationId: string
  clientName: string
  connectionId: string
  connectionName: string | null
  revision: string
  toolIds: string[]
  unavailableOnly: boolean
}) {
  const cancel = useRef<HTMLButtonElement>(null)
  const queryClient = useQueryClient()
  const remove = useMutation(mutationOptions.consumer.saveClientGrant())
  const action = unavailableOnly ? 'Remove unavailable selections' : 'Remove grant'

  return (
    <AlertDialogContent initialFocus={cancel}>
      <AlertDialogHeader>
        <AlertDialogTitle>{action}?</AlertDialogTitle>
        <AlertDialogDescription>
          {unavailableOnly
            ? `Clear the unavailable tool selections for ${connectionName} from ${clientName}.`
            : `Clear the saved tool selections for ${connectionName ?? 'this unavailable Connection'} from ${clientName}. To restore access, grant the tools again.`}
        </AlertDialogDescription>
      </AlertDialogHeader>
      {remove.error && (
        <p role="alert" className="text-sm text-destructive">
          {remove.error.message}
        </p>
      )}
      <AlertDialogFooter>
        <AlertDialogCancel ref={cancel} disabled={remove.isPending}>
          Cancel
        </AlertDialogCancel>
        <AlertDialogAction
          variant="destructive"
          disabled={remove.isPending}
          onClick={() => {
            remove.mutate(
              {
                personalId: target.personalId,
                authorizationId,
                connectionId,
                revision,
                changes: Object.fromEntries(
                  toolIds.map((id) => [id, { selected: false as const }]),
                ),
              },
              {
                onSuccess: () => alerts.popModal('removeClientGrant'),
                onError: () =>
                  void queryClient.invalidateQueries(
                    queryOptions.consumer.clientGrantEditor(target),
                  ),
              },
            )
          }}
        >
          {remove.isPending ? 'Removing…' : action}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  )
}
