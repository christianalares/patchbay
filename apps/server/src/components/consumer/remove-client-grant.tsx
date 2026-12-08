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
  unavailableToolIds,
}: {
  target: ClientGrantTarget
  authorizationId: string
  clientName: string
  connectionId: string
  connectionName: string | null
  revision: string
  unavailableToolIds?: string[] | undefined
}) {
  const cancel = useRef<HTMLButtonElement>(null)
  const queryClient = useQueryClient()
  const remove = useMutation(mutationOptions.consumer.removeClientGrant())
  const cleanup = useMutation(mutationOptions.consumer.saveClientGrant())
  const mutation = unavailableToolIds ? cleanup : remove
  const action = unavailableToolIds ? 'Remove unavailable selections' : 'Remove grant'

  return (
    <AlertDialogContent initialFocus={cancel}>
      <AlertDialogHeader>
        <AlertDialogTitle>{action}?</AlertDialogTitle>
        <AlertDialogDescription>
          {unavailableToolIds
            ? `Clear the unavailable tool selections for ${connectionName} from ${clientName}.`
            : `Remove the saved grant for ${connectionName ?? 'this unavailable Connection'} from ${clientName}. To restore access, add the Connection and select its tools again.`}
        </AlertDialogDescription>
      </AlertDialogHeader>
      {mutation.error && (
        <p role="alert" className="text-sm text-destructive">
          {mutation.error.message}
        </p>
      )}
      <AlertDialogFooter>
        <AlertDialogCancel ref={cancel} disabled={mutation.isPending}>
          Cancel
        </AlertDialogCancel>
        <AlertDialogAction
          variant="destructive"
          disabled={mutation.isPending}
          onClick={() => {
            const grant = { personalId: target.personalId, authorizationId, connectionId, revision }
            const callbacks = {
              onSuccess: () => alerts.popModal('removeClientGrant'),
              onError: () =>
                void queryClient.invalidateQueries(queryOptions.consumer.clientGrantEditor(target)),
            }
            if (unavailableToolIds) {
              cleanup.mutate(
                {
                  ...grant,
                  changes: Object.fromEntries(
                    unavailableToolIds.map((id) => [id, { selected: false as const }]),
                  ),
                },
                callbacks,
              )
            } else {
              remove.mutate(grant, callbacks)
            }
          }}
        >
          {mutation.isPending ? 'Removing…' : action}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  )
}
