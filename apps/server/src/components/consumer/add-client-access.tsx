import { useId, useState } from 'react'
import { modals } from '../../overlays'
import { Button } from '../ui/button'
import { Label } from '../ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import {
  type ClientGrantRow,
  type ClientGrantTarget,
  clientGrantWorkspaceLabel,
} from './client-grant-data'

export function AddClientAccess({
  target,
  choices,
  activeWorkspaceIds,
  onClose,
}: {
  target: ClientGrantTarget
  choices: ClientGrantRow[]
  activeWorkspaceIds: string[]
  onClose: () => void
}) {
  const titleId = useId()
  const workspaceId = useId()
  const connectionId = useId()
  const workspaces = [
    ...new Map(
      choices.map(({ connection }) => [
        connection.workspaceId,
        clientGrantWorkspaceLabel(connection.workspaceName),
      ]),
    ),
  ]
  const [workspace, setWorkspace] = useState<string | null>(null)
  const [connection, setConnection] = useState<string | null>(null)

  const currentWorkspace = workspaces.length === 1 ? workspaces[0]?.[0] : workspace
  const connections = choices.filter((row) => row.connection.workspaceId === currentWorkspace)
  const selected = connections.find((row) => row.connection.id === connection)

  if (!choices.length) {
    return (
      <section aria-labelledby={titleId} className="space-y-3 rounded-lg border bg-card p-3">
        <h2 id={titleId} className="text-sm font-semibold">
          Add access
        </h2>
        <p className="text-sm text-muted-foreground">
          There are no additional Connections to grant in the allowed workspaces.
        </p>
        <Button type="button" variant="outline" onClick={onClose}>
          Close
        </Button>
      </section>
    )
  }

  return (
    <section aria-labelledby={titleId} className="space-y-3 rounded-lg border bg-card p-3">
      <h2 id={titleId} className="text-sm font-semibold">
        Add access
      </h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor={workspaceId}>Workspace</Label>
          <Select
            items={workspaces.map(([value, label]) => ({ value, label }))}
            value={currentWorkspace ?? null}
            onValueChange={(value) => {
              setWorkspace(value)
              setConnection(null)
            }}
          >
            <SelectTrigger id={workspaceId} className="w-full">
              <SelectValue placeholder="Choose a workspace" />
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>
              {workspaces.map(([id, name]) => (
                <SelectItem key={id} value={id}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor={connectionId}>Connection</Label>
          <Select
            items={connections.map(({ connection }) => ({
              value: connection.id,
              label: connection.name,
            }))}
            value={selected?.connection.id ?? null}
            onValueChange={setConnection}
            disabled={connections.length === 0}
          >
            <SelectTrigger id={connectionId} className="w-full">
              <SelectValue placeholder="Choose a Connection" />
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>
              {connections.map(({ connection }) => (
                <SelectItem key={connection.id} value={connection.id}>
                  {connection.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {selected && !activeWorkspaceIds.includes(selected.connection.workspaceId) && (
          <p className="mr-auto text-sm text-muted-foreground">
            This adds {clientGrantWorkspaceLabel(selected.connection.workspaceName)} to the client’s
            access.
          </p>
        )}
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          disabled={!selected}
          onClick={() => {
            if (selected) {
              modals.pushModal('editClientGrant', {
                target,
                draft: selected,
                adding: true,
                onSaved: onClose,
              })
            }
          }}
        >
          Choose tools
        </Button>
      </div>
    </section>
  )
}
