import { workspaceRoleLabels } from '@patchbay/contracts'
import { type UseQueryResult, useMutation, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useContext, useState } from 'react'
import { type ConnectionWorkspace, connectionAccessDenied } from '../../lib/connection-workspace'
import { type MutationInput, mutationOptions } from '../../mutations'
import { type QueryOutput, queryOptions } from '../../queries'
import { ConnectionWorkspaceContext } from '../connections/connection-workspace'
import { DashboardTable } from '../dashboard/dashboard-table'
import { QueryError } from '../dashboard/query-state'
import { accessModeLabels } from '../forms/access-mode-choices'
import { ConnectionGrantForm } from '../forms/connection-grant-form'
import { Button } from '../ui/button'
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table'

type MemberMatrix = QueryOutput['memberConnectionGrants']['matrix']
type Grant = MemberMatrix['members'][number]['grant']
type Subject = {
  id: string
  name: string
  email?: string
  details?: string
  grant: Grant
}
type Matrix = {
  subjects: Subject[]
  tools: MemberMatrix['tools']
  paused: boolean
  recoveryRequired: boolean
}
type MatrixQuery = Pick<UseQueryResult<Matrix>, 'data' | 'isPending' | 'error' | 'refetch'>
type SaveInput = Omit<MutationInput['memberConnectionGrants']['save'], 'memberId'>
type RemoveInput = Omit<MutationInput['memberConnectionGrants']['remove'], 'memberId'>

export function MemberConnectionAccess({
  connectionId,
  scope,
}: {
  connectionId: string
  scope: ConnectionWorkspace
}) {
  const matrixQuery = useQuery({
    ...queryOptions.memberConnectionGrants.matrix(connectionId, scope),
    select: ({ members, tools, paused, recoveryRequired }): Matrix => {
      return {
        subjects: members.map(({ role, ...member }) => {
          return {
            ...member,
            details: `${member.email} · ${workspaceRoleLabels[role]}`,
          }
        }),
        tools,
        paused,
        recoveryRequired,
      }
    },
  })
  const saveGrantMutation = useMutation(mutationOptions.memberConnectionGrants.save(scope))
  const removeGrantMutation = useMutation(mutationOptions.memberConnectionGrants.remove(scope))

  return (
    <ConnectionAccessMatrix
      subjectType="Member"
      connectionId={connectionId}
      scope={scope}
      query={matrixQuery}
      error={saveGrantMutation.error ?? removeGrantMutation.error}
      saving={saveGrantMutation.isPending}
      removing={removeGrantMutation.isPending}
      clearErrors={() => {
        saveGrantMutation.reset()
        removeGrantMutation.reset()
      }}
      save={(memberId, input, onSuccess) => {
        return saveGrantMutation.mutate({ ...input, memberId }, { onSuccess })
      }}
      remove={(memberId, input, onSuccess) => {
        return removeGrantMutation.mutate({ ...input, memberId }, { onSuccess })
      }}
    />
  )
}

export function BotConnectionAccess({
  connectionId,
  scope,
}: {
  connectionId: string
  scope: ConnectionWorkspace
}) {
  const matrixQuery = useQuery({
    ...queryOptions.botConnectionGrants.matrix(connectionId, scope),
    select: ({ bots, tools, paused, recoveryRequired }): Matrix => {
      return {
        subjects: bots,
        tools,
        paused,
        recoveryRequired,
      }
    },
  })
  const saveGrantMutation = useMutation(mutationOptions.botConnectionGrants.save(scope))
  const removeGrantMutation = useMutation(mutationOptions.botConnectionGrants.remove(scope))

  return (
    <ConnectionAccessMatrix
      subjectType="Bot"
      connectionId={connectionId}
      scope={scope}
      query={matrixQuery}
      error={saveGrantMutation.error ?? removeGrantMutation.error}
      saving={saveGrantMutation.isPending}
      removing={removeGrantMutation.isPending}
      clearErrors={() => {
        saveGrantMutation.reset()
        removeGrantMutation.reset()
      }}
      save={(botId, input, onSuccess) => {
        return saveGrantMutation.mutate({ ...input, botId }, { onSuccess })
      }}
      remove={(botId, input, onSuccess) => {
        return removeGrantMutation.mutate({ ...input, botId }, { onSuccess })
      }}
    />
  )
}

function ConnectionAccessMatrix({
  subjectType,
  connectionId,
  scope,
  query,
  error,
  saving,
  removing,
  clearErrors,
  save,
  remove,
}: {
  subjectType: 'Member' | 'Bot'
  connectionId: string
  scope: ConnectionWorkspace
  query: MatrixQuery
  error: Error | null
  saving: boolean
  removing: boolean
  clearErrors: () => void
  save: (id: string, input: SaveInput, onSuccess: () => void) => void
  remove: (id: string, input: RemoveInput, onSuccess: () => void) => void
}) {
  const toolClassification = useContext(ConnectionWorkspaceContext)?.toolClassification ?? true
  const [draft, setDraft] = useState<{
    subject: Subject
    tools: MemberMatrix['tools']
  } | null>(null)
  const pending = saving || removing
  function refreshAccess() {
    setDraft(null)
    clearErrors()
    void query.refetch()
  }

  if (query.isPending) {
    return <p role="status">Loading {subjectType} access…</p>
  }

  if (!query.data || connectionAccessDenied(query.error) || connectionAccessDenied(error)) {
    return (
      <QueryError
        title="Access unavailable"
        message={query.error?.message ?? error?.message ?? `Could not load ${subjectType} access.`}
        onRetry={refreshAccess}
      />
    )
  }

  const { subjects, tools, paused, recoveryRequired } = query.data
  const formId = `${subjectType.toLowerCase()}-connection-grant`
  const target = draft && {
    connectionId,
    revision: draft.subject.grant?.revision ?? null,
  }

  return (
    <section aria-label={`${subjectType} access`} className="space-y-4">
      <h2 className="font-semibold">{subjectType} access</h2>
      {subjectType === 'Member' && (
        <p className="text-sm text-muted-foreground">
          Everyone in this Shared Workspace, including Owners and Admins, needs a grant to use this
          Connection through their clients.
        </p>
      )}
      {paused && (
        <p className="text-sm text-muted-foreground">
          Connection paused. Saved grants remain editable.
        </p>
      )}
      {recoveryRequired && !paused && (
        <p className="text-sm text-muted-foreground">
          Tool access resumes after Connection recovery.
        </p>
      )}
      {query.error && <p role="alert">{query.error.message}</p>}
      {subjectType === 'Bot' && !subjects.length ? (
        <p className="text-sm text-muted-foreground">
          <Link
            to="/clients"
            search={{ tab: 'bots', workspace: scope.workspaceId }}
            className="underline"
          >
            Create a Bot
          </Link>{' '}
          to grant it access to this Connection.
        </p>
      ) : (
        <DashboardTable aria-label={`${subjectType} Connection Grants`}>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">
                {subjectType === 'Member' ? 'Workspace Member' : 'Bot'}
              </TableHead>
              <TableHead scope="col">Grant</TableHead>
              <TableHead scope="col">Allowed observed tools</TableHead>
              <TableHead scope="col">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {subjects.map((subject) => {
              return (
                <TableRow key={subject.id}>
                  <TableCell>
                    <div className="font-medium">{subject.name}</div>
                    {subject.details && (
                      <div className="text-xs text-muted-foreground">{subject.details}</div>
                    )}
                  </TableCell>
                  <TableCell>
                    {subject.grant ? accessModeLabels[subject.grant.mode] : 'No grant'}
                  </TableCell>
                  <TableCell>
                    {subject.grant?.allowedCount ?? 0}
                    {subject.grant?.reviewRequired && (
                      <p className="text-xs text-muted-foreground">
                        {subject.grant.mode === 'selected'
                          ? 'Review required. Refresh tools, then approve the current tool definitions.'
                          : toolClassification
                            ? 'Review required. Refresh tools, then review the current tool effects.'
                            : 'Read-only classification is out of date. Effect review is unavailable here.'}
                      </p>
                    )}
                  </TableCell>
                  <TableCell>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={draft !== null || pending}
                      onClick={() => {
                        clearErrors()
                        setDraft({ subject, tools })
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
      {draft && target && (
        <section className="space-y-3 rounded-lg border bg-card p-4">
          <h3 className="font-medium">Grant for {draft.subject.email ?? draft.subject.name}</h3>
          <ConnectionGrantForm
            key={draft.subject.id}
            id={formId}
            defaults={{
              ...target,
              mode: draft.subject.grant?.mode ?? 'read-only',
              changes: [],
            }}
            grant={draft.subject.grant}
            tools={draft.tools}
            toolClassification={toolClassification}
            pending={pending}
            error={error?.message}
            onSave={(input) => {
              clearErrors()
              save(draft.subject.id, input, () => setDraft(null))
            }}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" form={formId} disabled={pending}>
              {saving ? 'Saving…' : 'Save grant'}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => setDraft(null)}
            >
              Cancel
            </Button>
            {draft.subject.grant && (
              <Button
                type="button"
                variant="destructive"
                disabled={pending}
                onClick={() => {
                  clearErrors()
                  remove(draft.subject.id, target, () => setDraft(null))
                }}
              >
                {removing ? 'Removing…' : 'Remove grant'}
              </Button>
            )}
          </div>
          {error && (
            <Button type="button" variant="outline" disabled={pending} onClick={refreshAccess}>
              Discard draft and refresh access
            </Button>
          )}
        </section>
      )}
    </section>
  )
}
