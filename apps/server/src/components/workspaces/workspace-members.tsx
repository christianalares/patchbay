import { workspaceRoleLabels } from '@patchbay/contracts'
import { useQuery } from '@tanstack/react-query'
import type { ConnectionWorkspace } from '../../lib/connection-workspace'
import { alerts } from '../../overlays'
import { queryOptions } from '../../queries'
import { DashboardTable } from '../dashboard/dashboard-table'
import { LoadingRows, QueryError } from '../dashboard/query-state'
import { Avatar, AvatarFallback } from '../ui/avatar'
import { Button } from '../ui/button'
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table'

const joinedDate = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' })

export function WorkspaceMembers({ scope }: { scope: ConnectionWorkspace }) {
  const roster = useQuery(queryOptions.workspaces.members(scope.personalId, scope.workspaceId))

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
              <TableCell>{workspaceRoleLabels[member.role]}</TableCell>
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
  )
}
