import { useMutation, useQuery } from '@tanstack/react-query'
import { useId } from 'react'
import { mutationOptions } from '../../mutations'
import { alerts, modals } from '../../overlays'
import { queryOptions } from '../../queries'
import { DashboardTable } from '../dashboard/dashboard-table'
import { LoadingRows, QueryError } from '../dashboard/query-state'
import { ClientNameForm } from '../forms/client-name-form'
import { Icon } from '../icon'
import { PageTitle } from '../page'
import { ProviderLogo } from '../provider-logo'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table'

import {
  type ClientGrantEditor,
  type ClientGrantTarget,
  clientGrantAccessDenied,
  clientGrantWorkspaceLabel,
  grantRows,
  hasClientGrant,
} from './client-grant-data'
import { ClientSkillAccess } from './client-skill-access'
import { ClientWorkspaceLimit } from './client-workspace-limit'
import { PersonalClientLabel } from './personal-client-label'

type SavedGrant = ClientGrantEditor['clients'][number]['unavailableGrants'][number]
type ClientLabel = Pick<ClientGrantEditor['clients'][number], 'id' | 'label'>

export function ClientConnectionGrants({ target }: { target: ClientGrantTarget }) {
  const sectionId = useId()
  const access = useQuery(queryOptions.consumer.clientGrantEditor(target))
  const accessDenied = clientGrantAccessDenied(access.error)
  const editor = accessDenied ? undefined : access.data
  const connectionView = 'connectionId' in target
  const client = connectionView ? undefined : editor?.clients[0]
  const limit = editor?.workspaceLimit
  const allRows = editor ? grantRows(editor) : []
  const rows = connectionView ? allRows : allRows.filter(hasClientGrant)
  const pausedGrants = client?.pausedGrants ?? []
  const activeWorkspaces = new Map(
    rows
      .filter(({ grant }) => grant.selected.length > 0)
      .map(({ connection }) => [
        connection.workspaceId,
        clientGrantWorkspaceLabel(connection.workspaceName),
      ]),
  )
  const groups = connectionView
    ? [{ id: 'clients', name: null, rows, paused: [] }]
    : [
        ...new Map(
          [...rows, ...pausedGrants].map(({ connection }) => [
            connection.workspaceId,
            clientGrantWorkspaceLabel(connection.workspaceName),
          ]),
        ),
      ]
        .sort(
          ([leftId, leftName], [rightId, rightName]) =>
            leftName.localeCompare(rightName) || leftId.localeCompare(rightId),
        )
        .map(([id, name]) => ({
          id,
          name,
          rows: rows.filter(({ connection }) => connection.workspaceId === id),
          paused: pausedGrants.filter(({ connection }) => connection.workspaceId === id),
        }))

  function confirmRemoval(
    client: ClientLabel,
    { connectionId, revision }: Pick<SavedGrant, 'connectionId' | 'revision'>,
    connectionName: string | null,
    unavailableToolIds?: string[],
  ) {
    alerts.pushModal('removeClientGrant', {
      target,
      authorizationId: client.id,
      clientName: client.label,
      connectionId,
      connectionName,
      revision,
      unavailableToolIds,
    })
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
              aria-haspopup="dialog"
              onClick={() => modals.pushModal('addClientAccess', { target })}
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
      {client && editor?.skillsAccess && (
        <ClientSkillAccess
          authorizationId={client.id}
          personalId={target.personalId}
          access={editor.skillsAccess}
          allowed={limit?.allowedWorkspaceIds?.includes(target.personalId) ?? true}
        />
      )}
      {client && limit && (
        <ClientWorkspaceLimit
          limit={limit}
          onEdit={() => {
            modals.pushModal('editClientWorkspaceLimit', {
              personalId: target.personalId,
              authorizationId: client.id,
              limit,
              onRefresh: () => void access.refetch(),
            })
          }}
        />
      )}
      {editor && rows.length === 0 && pausedGrants.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {connectionView
            ? editor.connections.length
              ? 'None of your Clients has editable tool access.'
              : 'No tools are currently available to grant.'
            : 'This client has no current Connection grants.'}
        </p>
      )}
      {(rows.length > 0 || pausedGrants.length > 0) && (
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
                        <GrantConnectionLabel connection={connection} />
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
                    <TableCell className="text-right">
                      <GrantActions
                        label={connectionView ? client.label : connection.name}
                        onEdit={() => modals.pushModal('editClientGrant', { target, draft: row })}
                        onRemove={
                          grant.saved
                            ? () => confirmRemoval(client, grant, connection.name)
                            : undefined
                        }
                        onRemoveUnavailable={
                          grant.unavailableToolIds.length > 0 && grant.selected.length > 0
                            ? () =>
                                confirmRemoval(
                                  client,
                                  grant,
                                  connection.name,
                                  grant.unavailableToolIds,
                                )
                            : undefined
                        }
                      />
                    </TableCell>
                  </TableRow>
                )
              })}
              {client &&
                group.paused.map(({ connection, revision, savedToolCount }) => (
                  <TableRow key={connection.id} className="text-muted-foreground">
                    <TableCell className="font-medium">
                      <GrantConnectionLabel connection={connection} paused />
                    </TableCell>
                    <TableCell>
                      {savedToolCount} saved {savedToolCount === 1 ? 'tool' : 'tools'}
                      <p className="text-xs">Not allowed</p>
                    </TableCell>
                    <TableCell className="text-right">
                      <GrantActions
                        label={connection.name}
                        onRemove={() =>
                          confirmRemoval(
                            client,
                            { connectionId: connection.id, revision },
                            connection.name,
                          )
                        }
                      />
                    </TableCell>
                  </TableRow>
                ))}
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
                    onClick={() => confirmRemoval(client, grant, null)}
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

function GrantActions({
  label,
  onEdit,
  onRemove,
  onRemoveUnavailable,
}: {
  label: string
  onEdit?: () => void
  onRemove?: (() => void) | undefined
  onRemoveUnavailable?: (() => void) | undefined
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon-sm" />}
        aria-label={`Grant actions for ${label}`}
      >
        <Icon name="ellipsis" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-max whitespace-nowrap">
        <DropdownMenuItem disabled={!onEdit} onClick={onEdit}>
          <Icon name="pencil" />
          Edit grant
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {onRemoveUnavailable && (
          <DropdownMenuItem variant="destructive" onClick={onRemoveUnavailable}>
            Remove unavailable selections
          </DropdownMenuItem>
        )}
        <DropdownMenuItem variant="destructive" disabled={!onRemove} onClick={onRemove}>
          <Icon name="trash" />
          Remove grant
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function GrantConnectionLabel({
  connection,
  paused = false,
}: {
  connection: Pick<ClientGrantEditor['connections'][number], 'bundledProviderId' | 'name'>
  paused?: boolean
}) {
  return (
    <div className="flex items-center gap-3">
      <ProviderLogo
        providerId={connection.bundledProviderId ?? undefined}
        name={connection.name}
        className={paused ? 'size-9 opacity-50' : 'size-9'}
      />
      <span className="wrap-anywhere">{connection.name}</span>
    </div>
  )
}

function EditClientName({ personalId, client }: { personalId: string; client: ClientLabel }) {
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
