import type { QueryOutput } from '../../queries'
import { Icon } from '../icon'
import { Badge } from '../ui/badge'
import { credentialInventory, toolTitle } from './credential-inventory'

type Connection = QueryOutput['connections']['inspect']

export function CredentialScopes({ connection }: { connection: Connection }) {
  const credentials = credentialInventory(connection)

  return (
    <section className="space-y-5" aria-label="Credential scopes">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <h2 className="text-lg font-semibold">Credentials</h2>
          <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">
            Each credential unlocks tools from the same source. Patchbay uses the credential shown
            below when calling a tool.
          </p>
        </div>
      </div>
      {
        <p className="rounded-lg bg-muted/50 px-4 py-3 text-sm">
          <span className="text-muted-foreground">Shared source</span>{' '}
          <span className="font-medium break-all">
            {connection.sourceIdentity || connection.endpoint}
          </span>
        </p>
      }
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {credentials.map((credential) => {
          const primary = credential.id === 'primary'

          return (
            <article
              key={credential.id}
              id={`credential-${credential.id}`}
              aria-label={`${credential.label} credential`}
              className="min-w-0 overflow-hidden rounded-xl border bg-card shadow-xs"
            >
              <div className="space-y-4 p-5">
                <div className="flex items-start gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Icon name="key" className="size-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="break-words font-semibold">{credential.label}</h3>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {primary ? 'Primary credential · ' : 'Additional credential · '}
                      {credential.type === 'header'
                        ? `API key · ${credential.headerName}`
                        : 'Bearer token'}
                    </p>
                  </div>
                  <Badge
                    variant={credential.status === 'reauth-required' ? 'destructive' : 'muted'}
                  >
                    {credential.status === 'reauth-required'
                      ? 'Needs attention'
                      : credential.configured
                        ? 'Saved'
                        : 'Missing'}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  Token stored securely · hidden after saving
                </p>
                <div className="border-t pt-4">
                  <p className="mb-3 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    Used by {credential.tools.length} tool
                    {credential.tools.length === 1 ? '' : 's'}
                  </p>
                  {credential.tools.length > 0 ? (
                    <ul className="space-y-2">
                      {credential.tools.map((tool) => {
                        return (
                          <li key={tool.id} className="flex items-start gap-2 text-sm">
                            <Icon
                              name="arrowRight"
                              className="mt-0.5 size-3.5 shrink-0 text-primary"
                            />
                            <span className="break-words">{toolTitle(tool.name)}</span>
                          </li>
                        )
                      })}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      No tools currently assigned. Refresh tools to discover access with this
                      credential.
                    </p>
                  )}
                </div>
              </div>
            </article>
          )
        })}
      </div>
    </section>
  )
}
