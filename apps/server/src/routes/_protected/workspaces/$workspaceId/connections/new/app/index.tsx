import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { ConnectionEditor } from '../../../../../../../components/connections/connection-editor'
import { connectionAppSearch } from '../../../../../../../components/connections/connection-workspace'
import { ConnectionsBreadcrumbs } from '../../../../../../../components/connections/connections-breadcrumbs'
import { WorkspaceOAuthSetup } from '../../../../../../../components/connections/workspace-oauth-setup'
import { WorkspaceOpenapiSetup } from '../../../../../../../components/connections/workspace-openapi-setup'
import { PageMain } from '../../../../../../../components/page'
import { canManageConnections } from '../../../../../../../components/workspaces/workspace-connections'
import { accessibleWorkspaceData } from '../../../../../../../lib/connection-workspace'
import { queryOptions } from '../../../../../../../queries'

export const Route = createFileRoute('/_protected/workspaces/$workspaceId/connections/new/app/')({
  staticData: { headerBreadcrumbs: AppSetupBreadcrumbs },
  validateSearch: connectionAppSearch,
  component: Screen,
})

function useSelectedApp() {
  const { personalId, selectedWorkspace } = Route.useRouteContext()
  const { workspaceId } = Route.useParams()
  const search = Route.useSearch()
  const canLoad = Boolean(selectedWorkspace && canManageConnections(selectedWorkspace))
  const library = useQuery({
    ...queryOptions.catalog.library({ personalId, workspaceId }),
    enabled: canLoad,
  })
  const apps = canLoad ? accessibleWorkspaceData(library) : undefined
  const app = apps?.find(
    (item) =>
      item.providerId === search.provider &&
      item.origin === search.origin &&
      item.setupId === search.setup,
  )

  return { app, search, error: library.error, isPending: library.isPending }
}

function AppSetupBreadcrumbs() {
  const { workspaceId } = Route.useParams()
  const { app } = useSelectedApp()

  return <ConnectionsBreadcrumbs current={app?.name ?? 'App setup'} workspaceId={workspaceId} />
}

function Screen() {
  const { app, search, error, isPending } = useSelectedApp()

  if (error && !app) {
    return <p role="alert">{error.message}</p>
  }
  if (isPending) {
    return <p role="status">Loading app…</p>
  }
  const preset = search.method === 'token' ? app?.tokenPreset : app?.preset
  if (!app || !preset) {
    return <p role="alert">This app is unavailable on this installation.</p>
  }
  return (
    <PageMain>
      {error && <p role="alert">{error.message} Your draft is retained.</p>}
      {preset.kind === 'oauth' ? (
        <WorkspaceOAuthSetup
          key={app.providerId}
          name={app.name}
          providerId={app.providerId}
          setupId={app.setupId}
          prerequisite={preset.prerequisite}
          writeSetup={app.writeSetup}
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
