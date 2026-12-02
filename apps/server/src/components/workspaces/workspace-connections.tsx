import { useQuery } from '@tanstack/react-query'
import { Link, Outlet } from '@tanstack/react-router'
import { useContext, useState } from 'react'
import { type ConnectionWorkspace, connectionAccessDenied } from '../../lib/connection-workspace'
import { alerts } from '../../overlays'
import { type QueryOutput, queryOptions } from '../../queries'
import { ConnectionCheck } from '../connections/connection-check'
import { ConnectionEditor } from '../connections/connection-editor'
import {
  ConnectionDestination,
  ConnectionWorkspaceContext,
  useConnectionRoutes,
  useConnectionWorkspace,
} from '../connections/connection-workspace'
import { CredentialScopes } from '../connections/credential-scopes'
import { UpstreamOAuthManager } from '../connections/upstream-oauth-manager'
import { WorkspaceBundledOAuthManager } from '../connections/workspace-oauth-manager'
import { PageNavigation } from '../dashboard/page-navigation'
import { QueryError } from '../dashboard/query-state'
import { PageMain, PageTitle } from '../page'
import { Button } from '../ui/button'
import { tabsTriggerClassName } from '../ui/tabs'
import { WorkspaceConnectionRestoreReview } from './workspace-connection-restore'

export function canManageConnections(workspace: QueryOutput['workspaces']['inspect']) {
  return workspace.kind === 'personal' || workspace.role === 'owner' || workspace.role === 'admin'
}

export function WorkspaceConnectionLayout({ id }: { id: string }) {
  const destination = useContext(ConnectionWorkspaceContext)
  const scope = useConnectionWorkspace()
  const routes = useConnectionRoutes()
  const query = useQuery(queryOptions.connections.inspect(id, scope))
  const connection = connectionAccessDenied(query.error) ? undefined : query.data

  return (
    <PageMain>
      <Link {...routes.list()} className="text-sm text-muted-foreground hover:underline">
        ← Connections
      </Link>
      {!connection && query.error ? (
        <QueryError
          title="Connection unavailable"
          message={query.error.message}
          onRetry={() => void query.refetch()}
        />
      ) : !connection ? (
        <p role="status">Loading Connection…</p>
      ) : (
        <>
          <div className="space-y-2">
            <ConnectionDestination />
            <PageTitle focusOnMount={false}>{connection.name}</PageTitle>
            <PageNavigation aria-label="Connection">
              <Link
                {...routes.details(id)}
                activeOptions={{ exact: true }}
                activeProps={{ 'data-active': '' }}
                className={tabsTriggerClassName}
              >
                Overview
              </Link>
              {scope && (
                <Link
                  to="/workspaces/$workspaceId/connections/$connectionId/tools"
                  params={{ workspaceId: scope.workspaceId, connectionId: id }}
                  activeProps={{ 'data-active': '' }}
                  className={tabsTriggerClassName}
                >
                  Tools
                </Link>
              )}
              {destination?.manage && (
                <>
                  {(destination.kind === 'shared' || connection.botGrantsAvailable) && (
                    <Link
                      to="/workspaces/$workspaceId/connections/$connectionId/access"
                      params={{
                        workspaceId: destination.workspaceId,
                        connectionId: id,
                      }}
                      activeProps={{ 'data-active': '' }}
                      className={tabsTriggerClassName}
                    >
                      Access
                    </Link>
                  )}
                  <Link
                    {...routes.authentication(id)}
                    activeProps={{ 'data-active': '' }}
                    className={tabsTriggerClassName}
                  >
                    Authentication
                  </Link>
                  <Link
                    to="/workspaces/$workspaceId/connections/$connectionId/settings"
                    params={{
                      workspaceId: destination.workspaceId,
                      connectionId: id,
                    }}
                    activeProps={{ 'data-active': '' }}
                    className={tabsTriggerClassName}
                  >
                    Settings
                  </Link>
                </>
              )}
            </PageNavigation>
          </div>
          {connection.restoreState === 'review-required' && destination?.manage && scope && (
            <WorkspaceConnectionRestoreReview id={id} scope={scope} />
          )}
          {connection.restoreState === 'consent-required' && (
            <p role="status" className="rounded-md border bg-muted/30 p-3 text-sm">
              Reconnect at the provider to grant fresh consent for this restored Connection.
              {destination?.manage && (
                <>
                  {' '}
                  <Link {...routes.authentication(id)} className="font-medium underline">
                    Reconnect
                  </Link>
                </>
              )}
            </p>
          )}
          {connection.restoreState === 'test-required' && (
            <p role="status" className="rounded-md border bg-muted/30 p-3 text-sm">
              Refresh tools to finish checking this restored Connection.
            </p>
          )}
          {connection.paused && (
            <p role="status" className="rounded-md border bg-muted/30 p-3 text-sm">
              This Connection is paused. A Workspace Owner or Admin must replace its provider
              credential.
              {destination?.manage && (
                <>
                  {' '}
                  <Link {...routes.authentication(id)} className="font-medium underline">
                    Reconnect
                  </Link>
                </>
              )}
            </p>
          )}
          {query.error && (
            <p role="alert">Refresh failed: {query.error.message} Your draft is retained.</p>
          )}
          <Outlet />
        </>
      )}
    </PageMain>
  )
}

export function WorkspaceConnectionOverview({ id }: { id: string }) {
  const destination = useContext(ConnectionWorkspaceContext)

  return destination?.manage ? (
    <ConnectionCheck id={id} showAuthenticationLink={false} />
  ) : (
    <p className="text-sm text-muted-foreground">
      Workspace Owners and Admins manage this Connection.
    </p>
  )
}

export function WorkspaceConnectionTools({ id }: { id: string }) {
  const destination = useContext(ConnectionWorkspaceContext)
  const scope = useConnectionWorkspace()
  const query = useQuery(queryOptions.connections.inspect(id, scope))

  if (query.error || !query.data) {
    return null
  }

  const { tools } = query.data

  return (
    <section aria-label="Observed tools" className="space-y-2">
      <h2 className="font-semibold">Observed tools</h2>
      {tools.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No tools have been observed for this Connection.
        </p>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {tools.map((tool) => {
            return (
              <li className="space-y-1 px-4 py-2 text-sm" key={tool.id}>
                <p className="font-medium">{tool.name}</p>
                {destination?.manage && destination.toolClassification && (
                  <Link
                    to="/workspaces/$workspaceId/connections/$connectionId/tools/$toolId"
                    params={{
                      workspaceId: destination.workspaceId,
                      connectionId: id,
                      toolId: tool.id,
                    }}
                    className="text-muted-foreground underline"
                    aria-label={`Review ${tool.name}`}
                  >
                    Review effect
                  </Link>
                )}
                {!tool.available && (
                  <p className="text-muted-foreground">{tool.reason || 'Unavailable'}</p>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

export function WorkspaceConnectionAuthentication({
  id,
  attemptId,
  startFailed,
}: {
  id: string
  attemptId?: string
  startFailed?: boolean
}) {
  const scope = useConnectionWorkspace()
  const query = useQuery(queryOptions.connections.inspect(id, scope))

  if (connectionAccessDenied(query.error) || !query.data) {
    return null
  }

  return (
    <WorkspaceAuthenticationDraft
      initial={query.data}
      attemptId={attemptId ?? ''}
      startFailed={startFailed ?? false}
    />
  )
}

function WorkspaceAuthenticationDraft({
  initial,
  attemptId,
  startFailed,
}: {
  initial: QueryOutput['connections']['inspect']
  attemptId: string
  startFailed: boolean
}) {
  const [connection] = useState(initial)
  const destination = useContext(ConnectionWorkspaceContext)

  if (connection.credential.type === 'oauth') {
    if (destination && !destination.providerIntegrations) {
      return <WorkspaceBundledOAuthManager id={connection.id} attemptId={attemptId} />
    }

    return (
      <UpstreamOAuthManager
        id={connection.id}
        attemptId={attemptId}
        authorizationError={
          startFailed ? 'Connection saved. Sign-in could not start. Try signing in again.' : ''
        }
      />
    )
  }

  if (connection.credential.type === 'none') {
    return (
      <p className="text-sm text-muted-foreground">This Connection has no saved credentials.</p>
    )
  }

  return (
    <>
      {destination?.kind === 'shared' && (
        <CredentialScopes connection={initial} workspaceId={destination.workspaceId} />
      )}
      <ConnectionEditor connection={connection} tokenOnly />
    </>
  )
}

export function WorkspaceConnectionSettings({ id }: { id: string }) {
  const scope = useConnectionWorkspace()
  const query = useQuery(queryOptions.connections.inspect(id, scope))

  if (connectionAccessDenied(query.error) || !query.data || !scope) {
    return null
  }

  return <WorkspaceSettingsDraft latest={query.data} scope={scope} />
}

function WorkspaceSettingsDraft({
  latest,
  scope,
}: {
  latest: QueryOutput['connections']['inspect']
  scope: ConnectionWorkspace
}) {
  const [connection] = useState(latest)

  return (
    <div className="space-y-6">
      <ConnectionEditor connection={connection} />
      <Button
        variant="destructive"
        onClick={() => alerts.pushModal('removeConnection', { connection: latest, scope })}
      >
        Remove Connection
      </Button>
    </div>
  )
}
