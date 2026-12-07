import { personalWorkspaceName } from '@patchbay/contracts'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { workspaceAccessDenied } from '../../lib/connection-workspace'
import { RequestResultError } from '../../lib/request-result'
import { type MutationInput, mutationOptions } from '../../mutations'
import { type QueryInput, type QueryOutput, queryOptions } from '../../queries'
import { DashboardTable } from '../dashboard/dashboard-table'
import { LoadingRows, QueryError } from '../dashboard/query-state'
import { ClientGrantForm } from '../forms/client-grant-form'
import { PageTitle } from '../page'
import { Button } from '../ui/button'
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table'

type Editor = QueryOutput['consumer']['clientGrantEditor']
type Client = Editor['clients'][number]
type SavedGrant = Client['unavailableGrants'][number]
type GrantChanges = MutationInput['consumer']['saveClientGrant']['changes']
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

function visibleDraftConnection(draft: GrantRow, rows: GrantRow[]) {
  const live = rows.find(
    ({ client, connection }) =>
      client.id === draft.client.id && connection.id === draft.connection.id,
  )
  if (!live) {
    return undefined
  }

  const pinned = new Map(draft.connection.tools.map(({ id, revision }) => [id, revision]))
  const tools = live.connection.tools.flatMap((tool) => {
    const revision = pinned.get(tool.id)

    return revision === undefined ? [] : [{ ...tool, revision }]
  })

  return tools.length ? { ...live.connection, tools } : undefined
}

function grantAccessDenied(error: unknown) {
  return (
    workspaceAccessDenied(error) ||
    (error instanceof RequestResultError && error.code === 'CLIENT_AUTHORIZATION_UNAVAILABLE')
  )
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
  const accessDenied = grantAccessDenied(access.error)
  const editor = accessDenied ? undefined : access.data
  const rows = editor ? grantRows(editor) : []
  const connectionView = 'connectionId' in target
  const client = connectionView ? undefined : editor?.clients[0]
  const draftConnection = draft && visibleDraftConnection(draft, rows)
  const selectionError =
    save.error instanceof RequestResultError &&
    ['CLIENT_CONSENT_TOOLS_CHANGED', 'CLIENT_GRANT_CHANGED', 'CLIENT_GRANT_LIMIT'].includes(
      save.error.code,
    )
      ? save.error.message
      : undefined

  if (
    draft &&
    (editor || accessDenied) &&
    draftConnection?.tools.length !== draft.connection.tools.length
  ) {
    // Keep the draft's write revision and drop choices as soon as the live view withdraws them.
    setDraft(draftConnection ? { ...draft, connection: draftConnection } : undefined)
  }

  function closeDraft() {
    setDraft(undefined)
    save.reset()
  }

  function submitGrant(
    authorizationId: string,
    {
      connectionId,
      revision,
      memberId,
    }: Pick<Client['grants'][number], 'connectionId' | 'revision' | 'memberId'>,
    changes: GrantChanges,
  ) {
    save.mutate(
      { personalId: target.personalId, authorizationId, connectionId, revision, memberId, changes },
      {
        onSuccess: closeDraft,
        onError: async (error) => {
          if (grantAccessDenied(error)) {
            setDraft(undefined)
            void access.refetch()
          } else if (error instanceof RequestResultError) {
            if (error.code === 'CLIENT_CONSENT_TOOLS_CHANGED') {
              const refreshed = await access.refetch()
              if (refreshed.isError) {
                setDraft((current) => (current === draft ? undefined : current))
              }
            } else if (error.code === 'CLIENT_GRANT_CHANGED') {
              void access.refetch()
            }
          }
        },
      },
    )
  }

  function removeUnavailable(authorizationId: string, grant: SavedGrant) {
    const changes: GrantChanges = {}
    for (const id of grant.unavailableToolIds) {
      changes[id] = { selected: false }
    }

    submitGrant(authorizationId, grant, changes)
  }

  return (
    <section aria-label="Client tool access" className="space-y-3">
      {connectionView ? (
        <h2 className="font-semibold">My Clients</h2>
      ) : (
        <PageTitle>{client?.label ?? 'Client tool access'}</PageTitle>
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
                    {grant.unavailableToolIds.length > 0 && (
                      <p className="text-xs text-muted-foreground">
                        {grant.unavailableToolIds.length} currently unavailable
                      </p>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-2">
                      {grant.unavailableToolIds.length > 0 && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={!!draft || save.isPending}
                          onClick={() => removeUnavailable(client.id, grant)}
                        >
                          Remove unavailable selections
                        </Button>
                      )}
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
                    </div>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </DashboardTable>
      )}
      {client && client.unavailableGrants.length > 0 && (
        <section aria-labelledby={`${formId}-unavailable`} className="space-y-2">
          <h2 id={`${formId}-unavailable`} className="font-semibold">
            Unavailable Connection grants
          </h2>
          <ul className="divide-y rounded-lg border">
            {client.unavailableGrants.map((grant, index) => {
              const count = grant.unavailableToolIds.length
              const countId = `${formId}-unavailable-${index}`

              return (
                <li
                  key={grant.connectionId}
                  className="flex items-center justify-between gap-3 p-3"
                >
                  <span id={countId} className="text-sm text-muted-foreground">
                    {count} saved {count === 1 ? 'tool' : 'tools'}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-describedby={countId}
                    disabled={!!draft || save.isPending}
                    onClick={() => removeUnavailable(client.id, grant)}
                  >
                    Remove unavailable grant
                  </Button>
                </li>
              )
            })}
          </ul>
        </section>
      )}
      {draft && draftConnection && (
        <section className="space-y-3 rounded-lg border bg-card p-4">
          {connectionView && <h3 className="font-medium">Grant for {draft.client.label}</h3>}
          <ClientGrantForm
            id={formId}
            connection={draftConnection}
            selected={draft.grant.selected}
            pending={save.isPending}
            error={selectionError ? undefined : save.error?.message}
            selectionError={selectionError}
            onSubmit={({ changes }) => submitGrant(draft.client.id, draft.grant, changes)}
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
