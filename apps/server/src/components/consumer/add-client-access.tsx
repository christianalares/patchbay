import { useQuery } from '@tanstack/react-query'
import { useEffect, useId, useState } from 'react'
import { modals } from '../../overlays'
import { queryOptions } from '../../queries'
import { Button } from '../ui/button'
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog'
import { Label } from '../ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import {
  type ClientGrantRow,
  type ClientGrantTarget,
  clientGrantAccessDenied,
  clientGrantWorkspaceLabel,
  grantRows,
  hasClientGrant,
} from './client-grant-data'
import { EditClientGrant } from './edit-client-grant'

function closeAddAccess() {
  modals.popModal('addClientAccess')
}

export function AddClientAccess({ target }: { target: ClientGrantTarget }) {
  const workspaceId = useId()
  const connectionId = useId()
  const [workspace, setWorkspace] = useState<string | null>(null)
  const [connection, setConnection] = useState<string | null>(null)
  const [draft, setDraft] = useState<ClientGrantRow>()
  const access = useQuery({
    ...queryOptions.consumer.clientGrantEditor(target),
    refetchOnMount: false,
  })
  const denied = clientGrantAccessDenied(access.error)

  useEffect(() => {
    if (denied) {
      closeAddAccess()
    }
  }, [denied])

  if (denied) {
    return null
  }
  if (draft) {
    return (
      <EditClientGrant
        target={target}
        draft={draft}
        onBack={() => setDraft(undefined)}
        onClose={closeAddAccess}
      />
    )
  }

  const rows = access.data ? grantRows(access.data) : []
  const choices = rows.filter((row) => !hasClientGrant(row))
  const workspaces = [
    ...new Map(
      choices.map(({ connection }) => [
        connection.workspaceId,
        clientGrantWorkspaceLabel(connection.workspaceName),
      ]),
    ),
  ]
  const currentWorkspace =
    workspaces.length === 1 ? workspaces[0]?.[0] : workspaces.find(([id]) => id === workspace)?.[0]
  const connections = choices.filter((row) => row.connection.workspaceId === currentWorkspace)
  const selected = connections.find((row) => row.connection.id === connection)

  if (!choices.length) {
    return (
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add access</DialogTitle>
          <DialogDescription>
            There are no additional Connections to grant in the allowed workspaces.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter showCloseButton />
      </DialogContent>
    )
  }

  const addsWorkspace =
    selected &&
    !rows.some(
      ({ connection, grant }) =>
        connection.workspaceId === selected.connection.workspaceId && grant.selected.length > 0,
    )

  return (
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>Add access</DialogTitle>
      </DialogHeader>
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
      {addsWorkspace && (
        <p className="text-sm text-muted-foreground">
          This adds {clientGrantWorkspaceLabel(selected.connection.workspaceName)} to the client’s
          access.
        </p>
      )}
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
        <Button
          type="button"
          disabled={!selected}
          onClick={() => {
            if (selected) {
              setDraft(selected)
            }
          }}
        >
          Choose tools
        </Button>
      </DialogFooter>
    </DialogContent>
  )
}
