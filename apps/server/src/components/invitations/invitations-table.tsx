import { workspaceRoleLabels } from '@patchbay/contracts'
import { useQuery } from '@tanstack/react-query'
import { alerts } from '../../overlays'
import { queryOptions } from '../../queries'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { FieldError } from '../ui/field'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table'
import { InvitationLink } from './invitation-link'

const statusLabels = {
  active: 'Ready to share',
  used: 'Used',
  revoked: 'Revoked',
  expired: 'Expired',
  unavailable: 'Unavailable',
}

const timestamp = new Intl.DateTimeFormat('en', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
})

function InvitationTime({ value }: { value: string }) {
  return (
    <time dateTime={value} title={value}>
      {timestamp.format(new Date(value))} UTC
    </time>
  )
}

export function InvitationsTable({
  scope,
  latestInvitationId,
}: {
  scope: Parameters<typeof queryOptions.invitations.list>[0]
  latestInvitationId?: string | undefined
}) {
  const invitationsQuery = useQuery(queryOptions.invitations.list(scope))
  if (invitationsQuery.error) {
    return <FieldError>{invitationsQuery.error.message}</FieldError>
  }

  return (
    <Table aria-label={scope.kind === 'account' ? 'Account invitations' : 'Workspace invitations'}>
      <TableHeader>
        <TableRow>
          <TableHead>Status</TableHead>
          <TableHead>Recipient</TableHead>
          <TableHead>{scope.kind === 'account' ? 'Created' : 'Workspace role'}</TableHead>
          <TableHead>Used at</TableHead>
          <TableHead>Link</TableHead>
          <TableHead className="text-right">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {!invitationsQuery.data?.length && (
          <TableRow>
            <TableCell colSpan={6} className="py-6 text-center text-muted-foreground">
              {invitationsQuery.isPending ? 'Loading invitations…' : 'No invitations yet.'}
            </TableCell>
          </TableRow>
        )}
        {invitationsQuery.data?.map((invite) => {
          return (
            <TableRow key={invite.id}>
              <TableCell>
                <Badge variant={invite.status === 'active' ? 'default' : 'secondary'}>
                  {statusLabels[invite.status]}
                </Badge>
                {invite.status === 'active' && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Expires <InvitationTime value={invite.expiresAt} />
                  </p>
                )}
              </TableCell>
              <TableCell className="text-muted-foreground">
                {invite.email || 'Anyone with the link'}
              </TableCell>
              <TableCell className="text-muted-foreground">
                {scope.kind === 'account' ? (
                  <InvitationTime value={invite.createdAt} />
                ) : invite.role ? (
                  workspaceRoleLabels[invite.role]
                ) : (
                  '—'
                )}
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
                {invite.url ? (
                  <InvitationLink
                    url={invite.url}
                    label={invite.id === latestInvitationId ? 'Invitation link' : 'Shareable URL'}
                  />
                ) : (
                  '—'
                )}
              </TableCell>
              <TableCell className="text-right">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    alerts.pushModal('manageInvitation', {
                      scope,
                      invitationId: invite.id,
                      action: invite.status === 'active' ? 'revoke' : 'delete',
                    })
                  }}
                >
                  {invite.status === 'active' ? 'Revoke' : 'Delete'}
                </Button>
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}
