import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { mutationOptions } from '../../mutations'
import { queryOptions } from '../../queries'
import { Button } from '../ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../ui/dialog'
import { Field, FieldGroup, FieldLabel } from '../ui/field'
import { Input } from '../ui/input'
import { useConnectionRoutes, useConnectionWorkspace } from './connection-workspace'
import { ProviderPermissions } from './provider-permissions'

export function WorkspaceBundledOAuthManager({ id, attemptId }: { id: string; attemptId: string }) {
  const scope = useConnectionWorkspace()
  const client = useQueryClient()
  const navigate = useNavigate()
  const routes = useConnectionRoutes()
  const status = useQuery(queryOptions.upstreamOAuth.bundledStatus(id, scope))
  const preview = useQuery(queryOptions.upstreamOAuth.preview(id, attemptId, scope))
  const start = useMutation(mutationOptions.upstreamOAuth.startBundled(scope))
  const confirm = useMutation(mutationOptions.upstreamOAuth.confirm(scope))
  const cancel = useMutation(mutationOptions.upstreamOAuth.cancel(scope))
  const disconnect = useMutation(mutationOptions.upstreamOAuth.disconnect(scope))
  const [clientId, setClientId] = useState('')
  const [clientSecret, setClientSecret] = useState('')
  const [changeApp, setChangeApp] = useState(false)
  const [disclosureOpen, setDisclosureOpen] = useState(false)
  const pending = start.isPending || confirm.isPending || cancel.isPending || disconnect.isPending
  const error =
    status.error ??
    preview.error ??
    (disclosureOpen ? null : start.error) ??
    confirm.error ??
    cancel.error ??
    disconnect.error
  const saved = status.data
  const proposed = preview.data
  if (!saved) {
    return error ? <p role="alert">{error.message}</p> : <p role="status">Loading OAuth setup…</p>
  }

  const showApp = !saved.managedApp && (saved.needsApp || changeApp)
  const managedGoogle = saved.managedApp === 'google'
  const signInText = saved.hasGrant
    ? 'Reconnect'
    : managedGoogle
      ? 'Connect Google'
      : 'Sign in with provider'
  const signInDisabled =
    pending ||
    (showApp && (!clientId.trim() || (saved.clientSecretRequired && !clientSecret.trim())))

  const startSignIn = () => {
    start.mutate(
      {
        id,
        revision: saved.revision,
        clientId: showApp ? clientId.trim() || undefined : undefined,
        clientSecret: showApp ? clientSecret.trim() || undefined : undefined,
      },
      {
        onSuccess: ({ authorizationUrl }) => {
          setClientSecret('')
          window.location.assign(authorizationUrl)
        },
      },
    )
  }

  async function reload() {
    setChangeApp(false)
    setClientId('')
    setClientSecret('')
    await Promise.all([
      status.refetch(),
      client.invalidateQueries(queryOptions.connections.inspect(id, scope)),
    ])
  }

  async function finish() {
    await navigate({ ...routes.authentication(id), replace: true })
    await reload()
  }

  return (
    <section className="max-w-2xl space-y-4" aria-label="Provider OAuth">
      {error && <p role="alert">{error.message}</p>}
      {proposed ? (
        <div className="space-y-3">
          <h2 className="text-base font-medium">Confirm provider access</h2>
          <p className="text-sm text-muted-foreground">
            Account identity is unverified. Confirm that you selected the intended account at the
            provider.
          </p>
          <ProviderPermissions scopes={proposed.scopes} />
          {proposed.requiredScopesMissing && (
            <p role="alert">Required permissions are missing. Cancel and restart sign-in.</p>
          )}
          {proposed.unexpectedScopes && !proposed.requiredScopesMissing && (
            <p role="alert">Google returned different permissions. Cancel and restart sign-in.</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={pending || proposed.requiredScopesMissing || proposed.unexpectedScopes}
              onClick={() =>
                confirm.mutate(
                  { id, attemptId, revision: saved.revision, confirmUnverifiedAccount: true },
                  { onSuccess: finish },
                )
              }
            >
              Confirm Connection
            </Button>
            <Button
              variant="outline"
              disabled={pending}
              onClick={() => cancel.mutate({ id, attemptId }, { onSuccess: finish })}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault()
            if (!managedGoogle && !signInDisabled) {
              startSignIn()
            }
          }}
        >
          {saved.discovery && !saved.connected ? (
            <div className="space-y-3 rounded-lg border p-4 text-sm">
              <h2 className="font-medium">Review OAuth settings</h2>
              <p className="text-muted-foreground">
                Check the provider before signing in. Patchbay registers a client if needed.
              </p>
              <dl className="grid gap-2 sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-x-5">
                {[
                  ['MCP resource', saved.discovery.resource],
                  ['Issuer', saved.discovery.issuer],
                  ['Sign-in URL', saved.discovery.authorizationEndpoint.url],
                  ['Registration URL', saved.discovery.registrationEndpoint?.url],
                  ['Token URL', saved.discovery.tokenEndpoint.url],
                  ['Client auth', 'None (public client)'],
                  ['Callback URL', saved.callback],
                  ['Permissions', saved.discovery.scopes.join(', ') || 'Provider defaults'],
                ].map(([label, value]) => {
                  return (
                    <div key={label} className="min-w-0 sm:contents">
                      <dt className="text-muted-foreground">{label}</dt>
                      <dd className="wrap-anywhere select-all">{value}</dd>
                    </div>
                  )
                })}
              </dl>
            </div>
          ) : (
            <p className="text-sm">
              {saved.connected
                ? 'Connected with OAuth'
                : saved.hasGrant
                  ? 'Reconnect to renew provider access.'
                  : saved.managedApp === 'slack'
                    ? 'Sign in to Slack and choose the workspace to authorize.'
                    : saved.managedApp === 'google'
                      ? 'Choose the Google account to authorize for this Connection.'
                      : 'Sign in with the provider to authorize this Connection.'}
            </p>
          )}
          {saved.hasGrant && <ProviderPermissions scopes={saved.scopes} />}
          {saved.preregistered && !saved.managedApp && (
            <p className="text-sm">
              {showApp
                ? 'Register this redirect URI with your provider.'
                : 'Redirect URI for reconnecting'}
              <code className="mt-1 block select-all break-all text-muted-foreground">
                {showApp ? saved.callback : saved.reconnectCallback}
              </code>
            </p>
          )}
          {showApp && (
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="provider-oauth-client-id">OAuth client ID</FieldLabel>
                <Input
                  id="provider-oauth-client-id"
                  value={clientId}
                  onChange={(event) => setClientId(event.target.value)}
                  disabled={pending}
                />
              </Field>
              {saved.clientSecretRequired && (
                <Field>
                  <FieldLabel htmlFor="provider-oauth-client-secret">
                    OAuth client secret
                  </FieldLabel>
                  <Input
                    id="provider-oauth-client-secret"
                    type="password"
                    autoComplete="new-password"
                    value={clientSecret}
                    onChange={(event) => setClientSecret(event.target.value)}
                    disabled={pending}
                  />
                </Field>
              )}
            </FieldGroup>
          )}
          <div className="flex flex-wrap gap-2">
            {managedGoogle ? (
              <Dialog
                open={disclosureOpen}
                onOpenChange={(open) => {
                  if (!pending) {
                    setDisclosureOpen(open)
                  }
                }}
              >
                <DialogTrigger render={<Button disabled={signInDisabled} />}>
                  {signInText}
                </DialogTrigger>
                <DialogContent showCloseButton={!pending}>
                  <DialogHeader>
                    <DialogTitle>How Patchbay uses Google data</DialogTitle>
                    <DialogDescription>{saved.googleDataAccess}</DialogDescription>
                    <p className="text-sm text-muted-foreground">
                      Patchbay stores the Google grant encrypted and uses it to run authorized
                      tools. Patchbay returns Google tool results to the MCP client that called the
                      tool. Google shows the requested permissions on the next screen.
                    </p>
                  </DialogHeader>
                  {start.error && <p role="alert">{start.error.message}</p>}
                  <DialogFooter>
                    <DialogClose render={<Button variant="outline" disabled={pending} />}>
                      Cancel
                    </DialogClose>
                    <Button type="button" disabled={signInDisabled} onClick={startSignIn}>
                      {start.isPending ? 'Starting sign-in…' : 'Continue to Google'}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            ) : (
              <Button type="submit" disabled={signInDisabled}>
                {start.isPending ? 'Starting sign-in…' : signInText}
              </Button>
            )}
            {saved.preregistered && !saved.managedApp && !saved.needsApp && (
              <Button
                type="button"
                variant="outline"
                disabled={pending}
                onClick={() => setChangeApp(!changeApp)}
              >
                {changeApp ? 'Use saved OAuth app' : 'Use a different OAuth app'}
              </Button>
            )}
            {saved.hasGrant && (
              <Button
                type="button"
                variant="outline"
                disabled={pending}
                onClick={() =>
                  disconnect.mutate({ id, revision: saved.revision }, { onSuccess: reload })
                }
              >
                Disconnect
              </Button>
            )}
          </div>
        </form>
      )}
    </section>
  )
}
