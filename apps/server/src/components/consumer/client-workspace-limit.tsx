import { useMutation } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { mutationOptions } from '../../mutations'
import { modals } from '../../overlays'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { Checkbox } from '../ui/checkbox'
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog'
import { type ClientGrantEditor, clientGrantWorkspaceLabel } from './client-grant-data'

type Limit = NonNullable<ClientGrantEditor['workspaceLimit']>

export function ClientWorkspaceLimit({ limit, onEdit }: { limit: Limit; onEdit: () => void }) {
  const allowed = limit.workspaces.filter(({ id }) => limit.allowedWorkspaceIds?.includes(id))

  return (
    <section
      aria-label="Workspace limit"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-3 py-2"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <h2 className="mr-1 text-sm font-medium">Allowed workspaces</h2>
        {limit.allowedWorkspaceIds === null ? (
          <span className="text-sm text-muted-foreground">Any workspace you can access</span>
        ) : allowed.length ? (
          allowed.map(({ id, name, kind }) => (
            <Badge key={id} variant="secondary">
              {clientGrantWorkspaceLabel(kind === 'personal' ? null : name)}
            </Badge>
          ))
        ) : (
          <span className="text-sm text-muted-foreground">None</span>
        )}
      </div>
      <Button type="button" size="sm" variant="outline" aria-haspopup="dialog" onClick={onEdit}>
        Edit limit
      </Button>
    </section>
  )
}

export function EditClientWorkspaceLimit({
  personalId,
  authorizationId,
  limit,
  onRefresh,
}: {
  personalId: string
  authorizationId: string
  limit: Limit
  onRefresh: () => void
}) {
  const titleId = useId()
  const formId = useId()
  const [original] = useState(limit)
  const [allowed, setAllowed] = useState(
    () => new Set(original.allowedWorkspaceIds ?? original.workspaces.map(({ id }) => id)),
  )
  const save = useMutation(mutationOptions.consumer.setClientWorkspaceLimit())
  const removedGrants = original.workspaces.reduce(
    (removed, workspace) => (allowed.has(workspace.id) ? removed : removed + workspace.grantCount),
    original.unlistedGrantCount,
  )
  const changed =
    original.allowedWorkspaceIds === null ||
    allowed.size !== original.allowedWorkspaceIds.length ||
    original.allowedWorkspaceIds.some((id) => !allowed.has(id))

  return (
    <DialogContent
      className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-lg"
      showCloseButton={!save.isPending}
    >
      <DialogHeader>
        <DialogTitle id={titleId}>Edit workspace limit</DialogTitle>
        <DialogDescription>
          Allowing a workspace makes its Connections available to grant.
        </DialogDescription>
      </DialogHeader>
      <form
        id={formId}
        aria-labelledby={titleId}
        className="-mx-6 space-y-3 overflow-y-auto px-6 py-1"
        onSubmit={(event) => {
          event.preventDefault()
          if (changed && !save.isPending && !save.error) {
            save.mutate(
              {
                personalId,
                authorizationId,
                workspaceIds: [...allowed],
                revision: original.revision,
              },
              { onSuccess: () => modals.popModal('editClientWorkspaceLimit') },
            )
          }
        }}
      >
        <fieldset className="divide-y rounded-md border">
          <legend className="sr-only">Allowed workspaces</legend>
          {original.workspaces.map(({ id, name, kind }) => (
            <label
              key={id}
              htmlFor={`${titleId}-${id}`}
              className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm"
            >
              <Checkbox
                id={`${titleId}-${id}`}
                checked={allowed.has(id)}
                disabled={save.isPending}
                onCheckedChange={(checked) => {
                  const next = new Set(allowed)
                  if (checked) {
                    next.add(id)
                  } else {
                    next.delete(id)
                  }
                  setAllowed(next)
                }}
              />
              {clientGrantWorkspaceLabel(kind === 'personal' ? null : name)}
            </label>
          ))}
        </fieldset>
        {removedGrants > 0 && (
          <p role="status" className="text-sm font-medium">
            Saving removes {removedGrants}{' '}
            {removedGrants === 1 ? 'Connection grant' : 'Connection grants'}.
          </p>
        )}
        {save.error && (
          <p role="alert" className="text-sm text-destructive">
            {save.error.message}
          </p>
        )}
      </form>
      <DialogFooter className="sm:flex-wrap">
        <DialogClose render={<Button variant="outline" disabled={save.isPending} />}>
          Cancel
        </DialogClose>
        {save.error ? (
          <Button
            type="button"
            onClick={() => {
              modals.popModal('editClientWorkspaceLimit')
              onRefresh()
            }}
          >
            Discard draft and refresh access
          </Button>
        ) : (
          <Button type="submit" form={formId} disabled={!changed || save.isPending}>
            {save.isPending
              ? 'Saving…'
              : removedGrants > 0
                ? `Save and remove ${removedGrants} ${removedGrants === 1 ? 'grant' : 'grants'}`
                : 'Save limit'}
          </Button>
        )}
      </DialogFooter>
    </DialogContent>
  )
}
