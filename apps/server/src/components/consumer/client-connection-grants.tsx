import { personalWorkspaceName } from '@patchbay/contracts'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { workspaceAccessDenied } from '../../lib/connection-workspace'
import { RequestResultError } from '../../lib/request-result'
import { mutationOptions } from '../../mutations'
import { type QueryInput, type QueryOutput, queryOptions } from '../../queries'
import { DashboardTable } from '../dashboard/dashboard-table'
import { LoadingRows, QueryError } from '../dashboard/query-state'
import { ClientGrantForm } from '../forms/client-grant-form'
import { PageTitle } from '../page'
import { Button } from '../ui/button'
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table'

type Editor = QueryOutput['consumer']['clientGrantEditor']
type Client = Editor['clients'][number]
type GrantRow = {
  client: Pick<Client, 'id' | 'label'>
  grant: Client['grants'][number]
  connection: Editor['connections'][number]
}

function grantRows({ clients, connections }: Editor) {
  const byId = new Map(connections.map((connection) => [connection.id, connection]))

  return clients.flatMap(({ id, label, grants }) => {
    return grants.flatMap((grant) => {
      const connection = byId.get(grant.connectionId)

      return connection ? [{ client: { id, label }, grant, connection }] : []
    })
  })
}

export function ClientConnectionGrants({
  target,
}: {
  target: QueryInput['consumer']['clientGrantEditor'][0]
}) {
  const formId = useId()
  const [draft, setDraft] = useState<GrantRow>()
  const access = useQuery(queryOptions.consumer.clientGrantEditor(target))
  const save = useMutation(mutationOptions.consumer.saveClientGrant())
  const accessDenied =
    workspaceAccessDenied(access.error) ||
    (access.error instanceof RequestResultError &&
      access.error.code === 'CLIENT_AUTHORIZATION_UNAVAILABLE')
  const editor = accessDenied ? undefined : access.data
  const rows = editor ? grantRows(editor) : []
  const connectionView = 'connectionId' in target

  function closeDraft() {
    setDraft(undefined)
    save.reset()
  }

  return (
    <section aria-label="Client tool access" className="space-y-3">
      {connectionView ? (
        <h2 className="font-semibold">My Clients</h2>
      ) : (
        <PageTitle>{editor?.clients[0]?.label ?? 'Client tool access'}</PageTitle>
      )}
      {access.isPending && <LoadingRows label="Loading Client grants…" />}
      {access.error && (
        <QueryError
          title={
            editor ? 'Client grants could not be refreshed' : 'Client grants could not be loaded'
          }
          message={access.error.message}
          {...(!accessDenied && { onRetry: () => void access.refetch() })}
        />
      )}
      {editor && !draft && save.error && (
        <QueryError title="Client grant could not be saved" message={save.error.message} />
      )}
      {editor && rows.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {editor.connections.length
            ? 'None of your Clients has editable tool access.'
            : 'No tools are currently available to grant.'}
        </p>
      )}
      {rows.length > 0 && (
        <DashboardTable aria-label="Client Connection Grants">
          <TableHeader>
            <TableRow>
              <TableHead>{connectionView ? 'Client' : 'Connection'}</TableHead>
              <TableHead>Tool access</TableHead>
              <TableHead className="w-px">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const { client, grant, connection } = row

              return (
                <TableRow key={connectionView ? client.id : connection.id}>
                  <TableCell className="font-medium">
                    {connectionView ? client.label : connection.name}
                    {!connectionView && (
                      <p className="text-xs font-normal text-muted-foreground">
                        {connection.workspaceName ?? personalWorkspaceName}
                      </p>
                    )}
                  </TableCell>
                  <TableCell>
                    {grant.selected.length} of {connection.tools.length} tools
                    {grant.unavailableCount > 0 && (
                      <p className="text-xs text-muted-foreground">
                        {grant.unavailableCount} currently unavailable
                      </p>
                    )}
                  </TableCell>
                  <TableCell>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!!draft || save.isPending}
                      onClick={() => {
                        save.reset()
                        setDraft(row)
                      }}
                    >
                      Edit grant
                    </Button>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </DashboardTable>
      )}
      {editor && draft && (
        <section className="space-y-3 rounded-lg border bg-card p-4">
          {connectionView && <h3 className="font-medium">Grant for {draft.client.label}</h3>}
          <ClientGrantForm
            id={formId}
            connection={draft.connection}
            selected={draft.grant.selected}
            pending={save.isPending}
            error={save.error?.message}
            onSubmit={({ changes }) => {
              save.mutate(
                {
                  personalId: target.personalId,
                  authorizationId: draft.client.id,
                  connectionId: draft.connection.id,
                  revision: draft.grant.revision,
                  changes,
                },
                {
                  onSuccess: closeDraft,
                  onError: (error) => {
                    if (
                      error instanceof RequestResultError &&
                      error.code === 'CLIENT_AUTHORIZATION_UNAVAILABLE'
                    ) {
                      setDraft(undefined)
                      void access.refetch()
                    }
                  },
                },
              )
            }}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" form={formId} disabled={save.isPending}>
              {save.isPending ? 'Saving…' : 'Save grant'}
            </Button>
            <Button type="button" variant="outline" disabled={save.isPending} onClick={closeDraft}>
              Cancel
            </Button>
            {save.error && (
              <Button
                type="button"
                variant="outline"
                disabled={save.isPending}
                onClick={() => {
                  closeDraft()
                  void access.refetch()
                }}
              >
                Discard draft and refresh access
              </Button>
            )}
          </div>
        </section>
      )}
    </section>
  )
}
