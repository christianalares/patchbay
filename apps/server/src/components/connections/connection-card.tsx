import { builtInPatchbayConnection } from '@patchbay/contracts'
import { Link } from '@tanstack/react-router'
import type { QueryOutput } from '../../queries'
import { Icon } from '../icon'
import { PatchbayLogo } from '../patchbay-logo'
import { ProviderLogo } from '../provider-logo'
import { Badge } from '../ui/badge'
import { Card, CardContent, CardFooter, CardHeader } from '../ui/card'

type Connection = QueryOutput['connections']['list'][number]
export function needsAttention(connection: Connection) {
  return (
    connection.credential.status === 'reauth-required' ||
    connection.credentialScopes.some((scope) => scope.credentialStatus === 'reauth-required') ||
    (!connection.credential.configured && connection.credential.type !== 'none')
  )
}

export function BuiltInConnectionCard() {
  const { name, connectionList, shortcutList, shortcutGet } = builtInPatchbayConnection

  return (
    <Link
      aria-label={`Inspect ${name}`}
      to="/connections/patchbay"
      className="group rounded-xl focus-visible:outline-2 focus-visible:outline-ring"
    >
      <Card className="h-full gap-0 border py-0 shadow-none ring-0 transition-colors group-hover:border-brand/40">
        <CardHeader className="flex items-start gap-4 p-5">
          <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-muted">
            <PatchbayLogo />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-semibold tracking-tight">{name}</h3>
            <p className="mt-1.5 text-xs text-muted-foreground">
              Lists accessible Connections and delivers Connection Shortcuts.
            </p>
          </div>
          <Icon name="arrowRight" className="size-4 shrink-0 text-muted-foreground" />
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2 px-5 pb-5">
          <code>{connectionList.name}</code>
          <code>{shortcutList.name}</code>
          <code>{shortcutGet.name}</code>
        </CardContent>
        <CardFooter className="justify-between border-t bg-muted/20 px-5 py-3 text-xs text-muted-foreground">
          <span className="flex items-center gap-2">
            <Icon name="check" className="size-3.5" />
            Installed
          </span>
          <span>Read-only</span>
        </CardFooter>
      </Card>
    </Link>
  )
}

export function ConnectionCard({ connection }: { connection: Connection }) {
  const savedCredentials =
    Number(connection.credential.configured) + connection.credentialScopes.length
  const attention = needsAttention(connection)

  return (
    <Link
      aria-label={`Inspect ${connection.name}`}
      to="/connections/$connectionId"
      params={{ connectionId: connection.id }}
      className="group block min-w-0 rounded-xl focus-visible:outline-2 focus-visible:outline-ring"
    >
      <Card className="h-full gap-0 border py-0 shadow-none ring-0 transition-colors group-hover:border-brand/40">
        <CardHeader className="flex items-start gap-4 p-5">
          <ProviderLogo
            providerId={connection.bundledProviderId ?? undefined}
            name={connection.name}
            className="size-12"
          />
          <div className="min-w-0 flex-1">
            <h3 className="break-words text-base font-semibold tracking-tight">
              {connection.name}
            </h3>
            <p className="mt-1.5 text-xs text-muted-foreground">
              {connection.catalog ? connection.providerName : 'Custom MCP server'}
            </p>
          </div>
          <Icon
            name="arrowRight"
            className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
          />
        </CardHeader>
        <CardContent className="min-w-0 flex-1 space-y-3 px-5 pb-5">
          <p className="truncate text-xs text-muted-foreground" title={connection.endpoint}>
            {connection.sourceIdentity ?? new URL(connection.endpoint).host}
          </p>
          {connection.credentialScopes.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {['Default token', ...connection.credentialScopes.map((scope) => scope.label)].map(
                (label) => {
                  return (
                    <Badge key={label} variant="muted" className="max-w-full">
                      <Icon name="key" data-icon="inline-start" className="shrink-0" />
                      <span className="truncate">{label}</span>
                    </Badge>
                  )
                },
              )}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              {savedCredentials} saved credential
              {savedCredentials === 1 ? '' : 's'}
            </p>
          )}
        </CardContent>
        <CardFooter className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/20 px-5 py-3">
          <Badge variant={attention ? 'destructive' : 'muted'}>
            {attention
              ? 'Authentication needs attention'
              : connection.credential.type === 'none'
                ? 'No authentication required'
                : 'Credentials saved'}
          </Badge>
          {connection.catalog?.pending && (
            <span className="text-xs font-medium text-primary">Update available</span>
          )}
        </CardFooter>
      </Card>
    </Link>
  )
}
