import { workspaceRoleLabels } from '@patchbay/contracts'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useContext, useState } from 'react'
import { type ConnectionWorkspace, connectionAccessDenied } from '../../lib/connection-workspace'
import { mutationOptions } from '../../mutations'
import { type QueryOutput, queryOptions } from '../../queries'
import { ConnectionWorkspaceContext } from '../connections/connection-workspace'
import { DashboardTable } from '../dashboard/dashboard-table'
import { QueryError } from '../dashboard/query-state'
import { accessModeLabels } from '../forms/access-mode-choices'
import { ConnectionGrantForm } from '../forms/connection-grant-form'
import { Button } from '../ui/button'
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table'

type MemberMatrix = QueryOutput['memberConnectionGrants']['matrix']
export function MemberConnectionAccess({
  connectionId,
  scope,
}: {
  connectionId: string
  scope: ConnectionWorkspace
}) {
  const query = useQuery(queryOptions.memberConnectionGrants.matrix(connectionId, scope))
  const saveGrantMutation = useMutation(mutationOptions.memberConnectionGrants.save(scope))
  const removeGrantMutation = useMutation(mutationOptions.memberConnectionGrants.remove(scope))
  const error = saveGrantMutation.error ?? removeGrantMutation.error
  function clearErrors() {
    saveGrantMutation.reset()
    removeGrantMutation.reset()
  }
  const toolClassification = useContext(ConnectionWorkspaceContext)?.toolClassification ?? true
  const [draft, setDraft] = useState<{
    member: MemberMatrix['members'][number]
    tools: MemberMatrix['tools']
  } | null>(null)
  const pending = saveGrantMutation.isPending || removeGrantMutation.isPending
  function refreshAccess() {
    setDraft(null)
    clearErrors()
    void query.refetch()
  }

  if (query.isPending) {
    return <p role="status">Loading Member access…</p>
  }

  if (!query.data || connectionAccessDenied(query.error) || connectionAccessDenied(error)) {
    return (
      <QueryError
        title="Access unavailable"
        message={query.error?.message ?? error?.message ?? 'Could not load Member access.'}
        onRetry={refreshAccess}
      />
    )
  }

  const { members, tools, paused, recoveryRequired } = query.data
  const formId = 'member-connection-grant'
  const target = draft && {
    connectionId,
    revision: draft.member.grant?.revision ?? null,
  }

  return (
    <section aria-label="Member access" className="space-y-4">
      <h2 className="font-semibold">Member access</h2>
      <p className="text-sm text-muted-foreground">
        Everyone in this Shared Workspace, including Owners and Admins, needs a grant to use this
        Connection through their clients.
      </p>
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
      <DashboardTable aria-label="Member Connection Grants">
        <TableHeader>
          <TableRow>
            <TableHead scope="col">Workspace Member</TableHead>
            <TableHead scope="col">Grant</TableHead>
            <TableHead scope="col">Allowed observed tools</TableHead>
            <TableHead scope="col">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {members.map((member) => {
            return (
              <TableRow key={member.id}>
                <TableCell>
                  <div className="font-medium">{member.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {member.email} · {workspaceRoleLabels[member.role]}
                  </div>
                </TableCell>
                <TableCell>
                  {member.grant ? accessModeLabels[member.grant.mode] : 'No grant'}
                </TableCell>
                <TableCell>
                  {member.grant?.allowedCount ?? 0}
                  {member.grant?.reviewRequired && (
                    <p className="text-xs text-muted-foreground">
                      {member.grant.mode === 'selected'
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
                      setDraft({ member, tools })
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
      {draft && target && (
        <section className="space-y-3 rounded-lg border bg-card p-4">
          <h3 className="font-medium">Grant for {draft.member.email}</h3>
          <ConnectionGrantForm
            key={draft.member.id}
            id={formId}
            defaults={{
              ...target,
              mode: draft.member.grant?.mode ?? 'read-only',
              changes: [],
            }}
            grant={draft.member.grant}
            tools={draft.tools}
            toolClassification={toolClassification}
            pending={pending}
            error={error?.message}
            onSave={(input) => {
              clearErrors()
              saveGrantMutation.mutate(
                { ...input, memberId: draft.member.id },
                { onSuccess: () => setDraft(null) },
              )
            }}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" form={formId} disabled={pending}>
              {saveGrantMutation.isPending ? 'Saving…' : 'Save grant'}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => setDraft(null)}
            >
              Cancel
            </Button>
            {draft.member.grant && (
              <Button
                type="button"
                variant="destructive"
                disabled={pending}
                onClick={() => {
                  clearErrors()
                  removeGrantMutation.mutate(
                    { ...target, memberId: draft.member.id },
                    { onSuccess: () => setDraft(null) },
                  )
                }}
              >
                {removeGrantMutation.isPending ? 'Removing…' : 'Remove grant'}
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
