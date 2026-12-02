import { workspaceRoleLabels } from '@patchbay/contracts'
import { useQuery } from '@tanstack/react-query'
import { alerts } from '../../overlays'
import { queryOptions } from '../../queries'
import { DashboardTable } from '../dashboard/dashboard-table'
import { Icon } from '../icon'
import { Avatar, AvatarFallback } from '../ui/avatar'
import { Button } from '../ui/button'
import { FieldError } from '../ui/field'
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table'
import { CopyInvitationLink } from './invitation-link'

const statusLabels = {
  active: 'Ready to share',
  used: 'Used',
  revoked: 'Revoked',
  expired: 'Expired',
  unavailable: 'Unavailable',
}

const timestamp = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'UTC',
})

function InvitationTime({ value }: { value: string }) {
  return (
    <time dateTime={value} title={value} className="text-xs tabular-nums">
      {timestamp.format(new Date(value))}
    </time>
  )
}

export function InvitationsTable({
  scope,
}: {
  scope: Parameters<typeof queryOptions.invitations.list>[0]
}) {
  const invitationsQuery = useQuery(queryOptions.invitations.list(scope))
  if (invitationsQuery.error) {
    return <FieldError>{invitationsQuery.error.message}</FieldError>
  }

  const isWorkspace = scope.kind === 'workspace'
  const tableName = isWorkspace ? 'Workspace invitations' : 'Account invitations'

  return (
    <DashboardTable aria-label={tableName}>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">Recipient</TableHead>
          {isWorkspace && <TableHead scope="col">Role</TableHead>}
          <TableHead scope="col">Status</TableHead>
          <TableHead scope="col">Created (UTC)</TableHead>
          <TableHead scope="col">Expires (UTC)</TableHead>
          <TableHead scope="col">Used (UTC)</TableHead>
          <TableHead scope="col" className="text-right">
            Actions
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {!invitationsQuery.data?.length && (
          <TableRow className="hover:bg-transparent">
            <TableCell colSpan={isWorkspace ? 7 : 6} className="text-center text-muted-foreground">
              <p className="py-4">
                {invitationsQuery.isPending ? 'Loading invitations…' : 'No invitations yet.'}
              </p>
            </TableCell>
          </TableRow>
        )}
        {invitationsQuery.data?.map((invite) => {
          const isActive = invite.status === 'active'

          return (
            <TableRow key={invite.id}>
              <TableCell className="min-w-36 font-medium">
                <div className="flex items-center gap-2.5">
                  <Avatar size="sm" aria-hidden="true">
                    <AvatarFallback>
                      {invite.email ? (
                        invite.email.slice(0, 2).toUpperCase()
                      ) : (
                        <Icon name="user" className="size-3.5" />
                      )}
                    </AvatarFallback>
                  </Avatar>
                  <span
                    className="max-w-36 truncate 2xl:max-w-56"
                    title={invite.email || undefined}
                  >
                    {invite.email || 'Anyone with the link'}
                  </span>
                </div>
              </TableCell>
              {isWorkspace && (
                <TableCell className="text-muted-foreground">
                  {invite.role ? workspaceRoleLabels[invite.role] : '—'}
                </TableCell>
              )}
              <TableCell>{statusLabels[invite.status]}</TableCell>
              <TableCell className="text-muted-foreground">
                <InvitationTime value={invite.createdAt} />
              </TableCell>
              <TableCell className="text-muted-foreground">
                {isActive ? <InvitationTime value={invite.expiresAt} /> : '—'}
              </TableCell>
              <TableCell className="text-muted-foreground">
                {invite.usedAt ? (
                  <InvitationTime value={invite.usedAt} />
                ) : invite.status === 'used' ? (
                  'Unrecorded'
                ) : (
                  '—'
                )}
              </TableCell>
              <TableCell>
                <div className="flex items-center justify-end gap-1">
                  {invite.url && <CopyInvitationLink url={invite.url} />}
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="text-muted-foreground"
                    aria-label={isActive ? 'Revoke' : 'Delete'}
                    title={isActive ? 'Revoke' : 'Delete'}
                    onClick={() => {
                      alerts.pushModal('manageInvitation', {
                        scope,
                        invitationId: invite.id,
                        action: isActive ? 'revoke' : 'delete',
                      })
                    }}
                  >
                    <Icon name={isActive ? 'ban' : 'trash'} />
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </DashboardTable>
  )
}
