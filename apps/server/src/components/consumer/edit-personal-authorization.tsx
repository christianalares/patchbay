import { useMutation, useQuery } from '@tanstack/react-query'
import { useId } from 'react'
import { workspaceAccessDenied } from '../../lib/connection-workspace'
import { mutationOptions } from '../../mutations'
import { modals } from '../../overlays'
import { queryOptions } from '../../queries'
import { QueryError } from '../dashboard/query-state'
import { ClientNameForm } from '../forms/client-name-form'
import { Button } from '../ui/button'
import { DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog'
import { ClientWorkspaceAccess } from './client-workspace-access'

export function EditPersonalAuthorization({
  personalId,
  authorizationId,
}: {
  personalId: string
  authorizationId: string
}) {
  const formId = useId()
  const client = useQuery({
    ...queryOptions.consumer.personalAuthorizations(personalId),
    refetchOnMount: false,
    select: (data) => data.items.find((item) => item.id === authorizationId),
  })
  const accessDenied = workspaceAccessDenied(client.error)
  const item = accessDenied ? undefined : client.data
  const rename = useMutation(mutationOptions.consumer.renamePersonalAuthorization())
  const workspaceAccess = useMutation(mutationOptions.consumer.setClientWorkspaceAccess())
  const busy = rename.isPending || workspaceAccess.isPending

  return (
    <DialogContent
      className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-lg"
      showCloseButton={!busy}
    >
      <DialogHeader>
        <DialogTitle>Edit client</DialogTitle>
      </DialogHeader>
      <div className="-mx-6 space-y-5 overflow-y-auto px-6 py-1">
        {client.isPending && <p role="status">Loading client…</p>}
        {item?.workspaceAccess && (
          <>
            <ClientNameForm
              id={formId}
              name={item.label}
              disabled={rename.isPending}
              error={rename.error?.message}
              onSubmit={({ label }) => {
                if (!busy) {
                  rename.mutate(
                    { personalId, authorizationId, label },
                    { onSuccess: () => modals.popModal('editPersonalAuthorization') },
                  )
                }
              }}
            />
            <ClientWorkspaceAccess
              access={item.workspaceAccess}
              disabled={busy}
              onAutomaticChange={(enabled) => {
                workspaceAccess.mutate({ kind: 'automatic', personalId, authorizationId, enabled })
              }}
              onWorkspaceChange={(workspaceId, enabled) => {
                workspaceAccess.mutate({
                  kind: 'workspace',
                  personalId,
                  authorizationId,
                  workspaceId,
                  enabled,
                })
              }}
            />
          </>
        )}
        {workspaceAccess.isPending && (
          <p role="status" className="text-xs text-muted-foreground">
            Saving Workspace access…
          </p>
        )}
        {workspaceAccess.error && (
          <QueryError
            title="Workspace access could not be saved"
            message={workspaceAccess.error.message}
            onRetry={() => {
              if (!busy && workspaceAccess.variables) {
                workspaceAccess.mutate(workspaceAccess.variables)
              }
            }}
          />
        )}
        {client.error && (
          <QueryError
            title={item ? 'Client could not be refreshed' : 'Client could not be loaded'}
            message={item ? 'Showing the last loaded settings.' : client.error.message}
            {...(!accessDenied && {
              onRetry: () => {
                void client.refetch()
              },
            })}
          />
        )}
        {!client.error && !client.isPending && !item?.workspaceAccess && (
          <p>This Client Authorization is unavailable.</p>
        )}
      </div>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" disabled={busy} />}>Close</DialogClose>
        {item?.workspaceAccess && (
          <Button type="submit" form={formId} disabled={busy}>
            {rename.isPending ? 'Saving name…' : 'Save name'}
          </Button>
        )}
      </DialogFooter>
    </DialogContent>
  )
}
