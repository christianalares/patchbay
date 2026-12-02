import { workspaceMemberRoleEditSchema, workspaceRoleLabels } from '@patchbay/contracts'
import { useMutation, useQuery } from '@tanstack/react-query'
import type { ConnectionWorkspace } from '../../lib/connection-workspace'
import { mutationOptions } from '../../mutations'
import { alerts } from '../../overlays'
import { queryOptions } from '../../queries'
import { DashboardTable } from '../dashboard/dashboard-table'
import { LoadingRows, QueryError } from '../dashboard/query-state'
import { Avatar, AvatarFallback } from '../ui/avatar'
import { Button } from '../ui/button'
import { FieldError } from '../ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table'

const editRole = workspaceMemberRoleEditSchema.shape.role
const roleOptions = editRole.options.map((value) => ({ value, label: workspaceRoleLabels[value] }))
const joinedDate = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' })

export function WorkspaceMembers({ scope }: { scope: ConnectionWorkspace }) {
  const roster = useQuery(queryOptions.workspaces.members(scope.personalId, scope.workspaceId))
  const roleMutation = useMutation(mutationOptions.workspaces.editMemberRole(scope))

  if (roster.error) {
    return (
      <QueryError
        title="Members could not be loaded"
        message={roster.error.message}
        onRetry={() => void roster.refetch()}
      />
    )
  }

  if (roster.isPending) {
    return <LoadingRows label="Loading Workspace members…" />
  }

  const showActions = roster.data.members.some(({ canRemove }) => canRemove)

  return (
    <>
      {roleMutation.error && <FieldError>{roleMutation.error.message}</FieldError>}
      <DashboardTable aria-label="Workspace members">
        <TableHeader>
          <TableRow>
            <TableHead scope="col">Member</TableHead>
            <TableHead scope="col">Role</TableHead>
            <TableHead scope="col">Joined</TableHead>
            {showActions && (
              <TableHead scope="col" className="text-right">
                Actions
              </TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {roster.data.members.map((member) => {
            const role = editRole.safeParse(member.role)
            return (
              <TableRow key={member.id}>
                <TableCell className="font-medium">
                  <div className="flex min-w-32 items-center gap-2.5">
                    <Avatar size="sm" aria-hidden="true">
                      <AvatarFallback>{member.name.slice(0, 2).toUpperCase()}</AvatarFallback>
                    </Avatar>
                    <span className="max-w-56 truncate" title={member.name}>
                      {member.name}
                    </span>
                  </div>
                </TableCell>
                <TableCell>
                  {member.canChangeRole && role.success ? (
                    <Select
                      value={role.data}
                      items={roleOptions}
                      disabled={roleMutation.isPending}
                      onValueChange={(next) => {
                        if (next && next !== role.data) {
                          roleMutation.mutate({
                            memberId: member.id,
                            observedRole: role.data,
                            role: next,
                          })
                        }
                      }}
                    >
                      <SelectTrigger size="sm" aria-label={`Role for ${member.name}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent alignItemWithTrigger={false}>
                        {roleOptions.map(({ value, label }) => (
                          <SelectItem key={value} value={value}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    workspaceRoleLabels[member.role]
                  )}
                </TableCell>
                <TableCell className="text-muted-foreground">
                  <time dateTime={member.joinedAt}>
                    {joinedDate.format(new Date(member.joinedAt))}
                  </time>
                </TableCell>
                {showActions && (
                  <TableCell className="text-right">
                    {member.canRemove && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-muted-foreground"
                        onClick={() =>
                          alerts.pushModal('removeWorkspaceMember', {
                            scope,
                            member: { id: member.id, name: member.name },
                          })
                        }
                      >
                        Remove member
                      </Button>
                    )}
                  </TableCell>
                )}
              </TableRow>
            )
          })}
        </TableBody>
      </DashboardTable>
    </>
  )
}
