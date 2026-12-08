import { useMutation, useQuery } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { type MutationInput, mutationOptions } from '../../mutations'
import { modals } from '../../overlays'
import { queryOptions } from '../../queries'
import { DashboardTable } from '../dashboard/dashboard-table'
import { LoadingRows, QueryError } from '../dashboard/query-state'
import { ClientNameForm } from '../forms/client-name-form'
import { PageTitle } from '../page'
import { ProviderLogo } from '../provider-logo'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table'

import { AddClientAccess } from './add-client-access'
import {
  type ClientGrantEditor,
  type ClientGrantRow,
  type ClientGrantTarget,
  clientGrantAccessDenied,
  clientGrantWorkspaceLabel,
} from './client-grant-data'
import { ClientWorkspaceLimit, EditClientWorkspaceLimit } from './client-workspace-limit'
import { PersonalClientLabel } from './personal-client-label'

type SavedGrant = ClientGrantEditor['clients'][number]['unavailableGrants'][number]
type GrantChanges = MutationInput['consumer']['saveClientGrant']['changes']

function grantRows({ clients, connections }: ClientGrantEditor): ClientGrantRow[] {
  const byId = new Map(connections.map((connection) => [connection.id, connection]))

  return clients.flatMap(({ id, label, grants }) => {
    return grants.flatMap((grant) => {
      const connection = byId.get(grant.connectionId)

      return connection ? [{ client: { id, label }, grant, connection }] : []
    })
  })
}

export function ClientConnectionGrants({ target }: { target: ClientGrantTarget }) {
  const sectionId = useId()
  const [panel, setPanel] = useState<'add' | 'limit'>()
  const access = useQuery(queryOptions.consumer.clientGrantEditor(target))
  const save = useMutation(mutationOptions.consumer.saveClientGrant())
  const accessDenied = clientGrantAccessDenied(access.error)
  const editor = accessDenied ? undefined : access.data
  const connectionView = 'connectionId' in target
  const client = connectionView ? undefined : editor?.clients[0]
  const limit = editor?.workspaceLimit
  const allRows = editor ? grantRows(editor) : []
  const rows = connectionView
    ? allRows
    : allRows.filter(({ grant }) => grant.selected.length || grant.unavailableToolIds.length)
  const choices = allRows.filter(
    ({ grant }) => !grant.selected.length && !grant.unavailableToolIds.length,
  )
  const activeWorkspaces = new Map(
    rows
      .filter(({ grant }) => grant.selected.length > 0)
      .map(({ connection }) => [
        connection.workspaceId,
        clientGrantWorkspaceLabel(connection.workspaceName),
      ]),
  )
  const groups = connectionView
    ? [{ id: 'clients', name: null, rows }]
    : [
        ...new Map(
          rows.map(({ connection }) => [
            connection.workspaceId,
            clientGrantWorkspaceLabel(connection.workspaceName),
          ]),
        ),
      ].map(([id, name]) => ({
        id,
        name,
        rows: rows.filter(({ connection }) => connection.workspaceId === id),
      }))

  function removeUnavailable(authorizationId: string, grant: SavedGrant) {
    const changes: GrantChanges = {}
    for (const id of grant.unavailableToolIds) {
      changes[id] = { selected: false }
    }

    const { connectionId, revision } = grant
    save.mutate(
      { personalId: target.personalId, authorizationId, connectionId, revision, changes },
      { onError: () => void access.refetch() },
    )
  }

  return (
    <section aria-label="Client tool access" className="space-y-3">
      {connectionView ? (
        <h2 className="font-semibold">My Clients</h2>
      ) : (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-2">
            <PageTitle>
              {client ? (
                <PersonalClientLabel personalId={target.personalId} authorization={client} wrap />
              ) : (
                'Client tool access'
              )}
            </PageTitle>
            {client && (
              <div className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
                {activeWorkspaces.size ? (
                  <>
                    <span>Access in</span>
                    {[...activeWorkspaces].map(([id, name]) => (
                      <Badge key={id} variant="secondary">
                        {name}
                      </Badge>
                    ))}
                  </>
                ) : (
                  'No tool access'
                )}
              </div>
            )}
          </div>
          {client && (
            <Button
              type="button"
              aria-expanded={panel === 'add'}
              onClick={() => setPanel(panel === 'add' ? undefined : 'add')}
            >
              Add access
            </Button>
          )}
        </div>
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
      {client && <EditClientName personalId={target.personalId} client={client} />}
      {client && limit && (
        <ClientWorkspaceLimit
          limit={limit}
          editing={panel === 'limit'}
          onEdit={() => setPanel(panel === 'limit' ? undefined : 'limit')}
        />
      )}
      {client && limit && panel === 'limit' && (
        <EditClientWorkspaceLimit
          personalId={target.personalId}
          authorizationId={client.id}
          limit={limit}
          onClose={() => setPanel(undefined)}
          onRefresh={() => {
            setPanel(undefined)
            void access.refetch()
          }}
        />
      )}
      {client && panel === 'add' && (
        <AddClientAccess
          target={target}
          choices={choices}
          activeWorkspaceIds={[...activeWorkspaces.keys()]}
          onClose={() => setPanel(undefined)}
        />
      )}
      {editor && save.error && (
        <QueryError title="Client grant could not be saved" message={save.error.message} />
      )}
      {editor && rows.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {connectionView
            ? editor.connections.length
              ? 'None of your Clients has editable tool access.'
              : 'No tools are currently available to grant.'
            : 'This client has no current Connection grants.'}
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
          {groups.map((group) => (
            <TableBody key={group.id}>
              {group.name && (
                <TableRow className="bg-muted/50">
                  <TableHead scope="rowgroup" colSpan={3}>
                    {group.name}
                  </TableHead>
                </TableRow>
              )}
              {group.rows.map((row) => {
                const { client, grant, connection } = row

                return (
                  <TableRow key={connectionView ? client.id : connection.id}>
                    <TableCell className="font-medium">
                      {connectionView ? (
                        <PersonalClientLabel
                          personalId={target.personalId}
                          authorization={client}
                        />
                      ) : (
                        <div className="flex items-center gap-3">
                          <ProviderLogo
                            providerId={connection.bundledProviderId ?? undefined}
                            name={connection.name}
                            className="size-9"
                          />
                          <span className="wrap-anywhere">{connection.name}</span>
                        </div>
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
                            disabled={save.isPending}
                            onClick={() => removeUnavailable(client.id, grant)}
                          >
                            Remove unavailable selections
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={save.isPending}
                          onClick={() => {
                            save.reset()
                            modals.pushModal('editClientGrant', { target, draft: row })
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
          ))}
        </DashboardTable>
      )}
      {client && client.unavailableGrants.length > 0 && (
        <section aria-labelledby={`${sectionId}-unavailable`} className="space-y-2">
          <h2 id={`${sectionId}-unavailable`} className="font-semibold">
            Unavailable Connection grants
          </h2>
          <ul className="divide-y rounded-lg border">
            {client.unavailableGrants.map((grant, index) => {
              const count = grant.unavailableToolIds.length
              const countId = `${sectionId}-unavailable-${index}`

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
                    disabled={save.isPending}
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
    </section>
  )
}

function EditClientName({
  personalId,
  client,
}: {
  personalId: string
  client: Pick<ClientGrantEditor['clients'][number], 'id' | 'label'>
}) {
  const formId = useId()
  const rename = useMutation(mutationOptions.consumer.renamePersonalAuthorization())

  return (
    <div className="max-w-lg">
      <ClientNameForm
        id={formId}
        name={client.label}
        disabled={rename.isPending}
        error={rename.error?.message}
        action={
          <Button type="submit" disabled={rename.isPending}>
            {rename.isPending ? 'Saving name…' : 'Save name'}
          </Button>
        }
        onSubmit={({ label }) => rename.mutate({ personalId, authorizationId: client.id, label })}
      />
    </div>
  )
}
