import { useMutation } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { mutationOptions } from '../../mutations'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { Checkbox } from '../ui/checkbox'
import { type ClientGrantEditor, clientGrantWorkspaceLabel } from './client-grant-data'

type Limit = NonNullable<ClientGrantEditor['workspaceLimit']>

export function ClientWorkspaceLimit({
  limit,
  editing,
  onEdit,
}: {
  limit: Limit
  editing: boolean
  onEdit: () => void
}) {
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
      <Button type="button" size="sm" variant="outline" aria-expanded={editing} onClick={onEdit}>
        Edit limit
      </Button>
    </section>
  )
}

export function EditClientWorkspaceLimit({
  personalId,
  authorizationId,
  limit,
  onClose,
  onRefresh,
}: {
  personalId: string
  authorizationId: string
  limit: Limit
  onClose: () => void
  onRefresh: () => void
}) {
  const titleId = useId()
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
    <form
      aria-labelledby={titleId}
      className="space-y-3 rounded-lg border bg-card p-3"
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
            { onSuccess: onClose },
          )
        }
      }}
    >
      <h2 id={titleId} className="text-sm font-semibold">
        Edit workspace limit
      </h2>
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
      <p className="text-sm text-muted-foreground">
        Allowing a workspace makes its Connections available to grant.
      </p>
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
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" disabled={save.isPending} onClick={onClose}>
          Cancel
        </Button>
        {save.error ? (
          <Button type="button" onClick={onRefresh}>
            Discard draft and refresh access
          </Button>
        ) : (
          <Button type="submit" disabled={!changed || save.isPending}>
            {save.isPending
              ? 'Saving…'
              : removedGrants > 0
                ? `Save and remove ${removedGrants} ${removedGrants === 1 ? 'grant' : 'grants'}`
                : 'Save limit'}
          </Button>
        )}
      </div>
    </form>
  )
}
