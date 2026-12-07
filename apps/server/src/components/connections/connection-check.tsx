import { gmailAttachmentToolName } from '@patchbay/contracts'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { mutationOptions } from '../../mutations'
import { queryOptions } from '../../queries'
import { Button, buttonVariants } from '../ui/button'
import { useConnectionRoutes, useConnectionWorkspace } from './connection-workspace'
export function ConnectionCheck({
  id,
  showAuthenticationLink = true,
}: {
  id: string
  showAuthenticationLink?: boolean
}) {
  const scope = useConnectionWorkspace()
  const routes = useConnectionRoutes()
  const query = useQuery(queryOptions.connections.inspect(id, scope))
  const probe = useMutation(mutationOptions.connections.probe(scope))
  const connection = query.data

  if (!connection) {
    return null
  }

  const checked =
    probe.isSuccess && probe.data.connectionId === id && probe.data.revision === connection.revision
  const canEnableGmailAttachments =
    !!scope &&
    connection.bundledProviderId === 'gmail' &&
    (!connection.restoreState || connection.restoreState === 'repaired') &&
    !connection.tools.some(({ name }) => name === gmailAttachmentToolName)
  const savedCredentials =
    Number(connection.credential.configured) + connection.credentialScopes.length

  return (
    <section className="space-y-3 rounded-lg border bg-muted/30 p-5" aria-label="Connection check">
      <h2 className="font-semibold">
        {checked ? 'Tool discovery completed' : 'Last observed tools'}
      </h2>
      <p className="text-sm">
        {connection.tools.filter((tool) => tool.available).length} supported tools ·{' '}
        {savedCredentials} saved credential
        {savedCredentials === 1 ? '' : 's'}
      </p>
      <p className="text-sm text-muted-foreground">
        {checked
          ? 'Tool calls enforce current credentials and live policy.'
          : connection.tools.length > 0
            ? 'Tools were observed previously. Refresh to check current upstream access.'
            : 'No stored tool definitions. Refresh to check upstream access.'}
      </p>
      {(connection.credential.status === 'reauth-required' ||
        connection.credentialScopes.some(
          (scope) => scope.credentialStatus === 'reauth-required',
        )) && (
        <p role="alert">
          A saved credential needs attention. Open Authentication to replace it or sign in again.
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <Button
          disabled={probe.isPending || connection.paused}
          onClick={() => probe.mutate({ id })}
        >
          {probe.isPending ? 'Refreshing…' : 'Refresh tools'}
        </Button>
        {canEnableGmailAttachments && (
          <Button
            variant="outline"
            disabled={probe.isPending || connection.paused}
            onClick={() => probe.mutate({ id, enableGmailAttachments: true })}
          >
            Enable Gmail attachments
          </Button>
        )}
        {showAuthenticationLink && (
          <Link className={buttonVariants({ variant: 'outline' })} {...routes.authentication(id)}>
            Manage authentication
          </Link>
        )}
      </div>
      {probe.error && (
        <p role="alert">
          {probe.error.message} Check the endpoint in Settings or update Authentication, then retry.
        </p>
      )}
      {checked && (
        <p role="status">
          Tools refreshed. {probe.data.tools.filter((tool) => tool.available).length} supported
          tools.
        </p>
      )}
    </section>
  )
}
