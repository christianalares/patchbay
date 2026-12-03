import type { ConnectionWorkspace } from '../../lib/connection-workspace'
import { alerts, modals } from '../../overlays'
import type { QueryOutput } from '../../queries'
import { DashboardTable } from '../dashboard/dashboard-table'
import { Icon } from '../icon'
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

const statusBadges = {
  active: { label: 'Active', variant: 'success' },
  expired: { label: 'Expired', variant: 'muted' },
  revoked: { label: 'Revoked', variant: 'destructive' },
} as const

export function BotTokensTable({
  tokens,
  scope,
  botId,
  delivering,
}: {
  tokens: QueryOutput['bots']['inspect']['tokens']
  scope: ConnectionWorkspace
  botId: string
  delivering: boolean
}) {
  const now = Date.now()

  return (
    <DashboardTable aria-label="Bot tokens">
      <TableHeader>
        <TableRow>
          <TableHead>Token</TableHead>
          <TableHead>Value</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Created on</TableHead>
          <TableHead>Expires on</TableHead>
          <TableHead className="w-px">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {tokens.map((token) => {
          const expired = token.expiresAt !== null && token.expiresAt <= now
          const revoked = token.revokedAt !== null
          const status = statusBadges[revoked ? 'revoked' : expired ? 'expired' : 'active']

          return (
            <TableRow key={token.id}>
              <TableCell className="font-medium">{token.name}</TableCell>
              <TableCell>
                <div className="flex items-center gap-1">
                  <code className="text-muted-foreground">••••••••{token.suffix}</code>
                  {!revoked && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Reveal token for ${token.name}`}
                      title="Reveal token"
                      onClick={() =>
                        modals.pushModal('revealBotToken', { scope, botId, tokenId: token.id })
                      }
                    >
                      <Icon name="eye" />
                    </Button>
                  )}
                </div>
              </TableCell>
              <TableCell>
                <Badge variant={status.variant}>{status.label}</Badge>
              </TableCell>
              <TableCell className="text-muted-foreground">
                <TokenDate value={token.createdAt} />
              </TableCell>
              <TableCell className="text-muted-foreground">
                {token.expiresAt === null ? 'Never expires' : <TokenDate value={token.expiresAt} />}
              </TableCell>
              <TableCell className="text-right">
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={<Button variant="ghost" size="icon-sm" />}
                    aria-label={`Actions for ${token.name}`}
                    disabled={delivering}
                  >
                    <Icon name="ellipsis" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-max whitespace-nowrap">
                    {revoked ? (
                      <DropdownMenuItem
                        variant="destructive"
                        onClick={() => alerts.pushModal('deleteBotToken', { scope, botId, token })}
                      >
                        <Icon name="trash" />
                        Delete token
                      </DropdownMenuItem>
                    ) : (
                      <>
                        <DropdownMenuItem
                          onClick={() =>
                            modals.pushModal('manageBotToken', { scope, botId, token })
                          }
                        >
                          <Icon name="rotateClockwise" />
                          Rotate token
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          variant="destructive"
                          onClick={() =>
                            alerts.pushModal('revokeBotToken', { scope, botId, token })
                          }
                        >
                          <Icon name="ban" />
                          Revoke token
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </DashboardTable>
  )
}

function TokenDate({ value }: { value: number }) {
  const iso = new Date(value).toISOString()

  return (
    <time dateTime={iso} title={iso}>
      {iso.slice(0, 10)} UTC
    </time>
  )
}
