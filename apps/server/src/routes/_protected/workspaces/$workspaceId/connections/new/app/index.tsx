import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ConnectionAppSetup } from '../../../../../../../components/connections/connection-app-setup'
import { ConnectionEditor } from '../../../../../../../components/connections/connection-editor'
import { connectionAppSearch } from '../../../../../../../components/connections/connection-workspace'
import { WorkspaceOAuthSetup } from '../../../../../../../components/connections/workspace-oauth-setup'
import { WorkspaceOpenapiSetup } from '../../../../../../../components/connections/workspace-openapi-setup'
import { PageMain } from '../../../../../../../components/page'
import { workspaceAccessDenied } from '../../../../../../../lib/connection-workspace'
import { queryOptions } from '../../../../../../../queries'

export const Route = createFileRoute('/_protected/workspaces/$workspaceId/connections/new/app/')({
  validateSearch: connectionAppSearch,
  component: Screen,
})

function Screen() {
  const search = Route.useSearch()
  const { selectedWorkspace } = Route.useRouteContext()
  return selectedWorkspace.providerIntegrations ? (
    <ConnectionAppSetup search={search} />
  ) : (
    <StaticApp />
  )
}

function StaticApp() {
  const { personalId, selectedWorkspace } = Route.useRouteContext()
  const search = Route.useSearch()
  const library = useQuery(
    queryOptions.catalog.library({ personalId, workspaceId: selectedWorkspace.id }),
  )
  const app = library.data?.find(
    (item) =>
      item.providerId === search.provider &&
      item.origin === search.origin &&
      item.setupId === search.setup,
  )
  if (library.error && (!app || workspaceAccessDenied(library.error))) {
    return <p role="alert">{library.error.message}</p>
  }
  if (library.isPending) {
    return <p role="status">Loading app…</p>
  }
  const preset = search.method === 'token' ? app?.tokenPreset : app?.preset
  if (!app || !preset) {
    return <p role="alert">This app is unavailable on this installation.</p>
  }
  return (
    <PageMain>
      <Link
        to="/connections/new"
        search={{ workspace: selectedWorkspace.id }}
        className="text-sm text-muted-foreground hover:underline"
      >
        ← Choose an app
      </Link>
      {library.error && <p role="alert">{library.error.message} Your draft is retained.</p>}
      {preset.kind === 'oauth' ? (
        <WorkspaceOAuthSetup
          key={app.providerId}
          name={app.name}
          providerId={app.providerId}
          setupId={app.setupId}
          prerequisite={preset.prerequisite}
          tokenSetup={app.tokenPreset ? { ...search, method: 'token' } : undefined}
        />
      ) : preset.kind === 'openapi' ? (
        <WorkspaceOpenapiSetup
          key={app.providerId}
          name={app.name}
          providerId={app.providerId}
          setupId={app.setupId}
          prerequisite={preset.prerequisite}
        />
      ) : (
        <ConnectionEditor
          key={app.providerId}
          simple
          connection={undefined}
          preset={{ ...preset, name: app.name }}
        />
      )}
    </PageMain>
  )
}
