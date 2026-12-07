import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Link, Outlet } from '@tanstack/react-router'
import { DashboardBreadcrumbs } from '../../../../components/dashboard/dashboard-breadcrumbs'
import { PageNavigation } from '../../../../components/dashboard/page-navigation'
import { PageMain } from '../../../../components/page'
import { ProviderLogo } from '../../../../components/provider-logo'
import { tabsTriggerClassName } from '../../../../components/ui/tabs'
import { connectionAccessDenied } from '../../../../lib/connection-workspace'
import { queryOptions } from '../../../../queries'
export const Route = createFileRoute('/_protected/connections/$connectionId')({
  staticData: { headerBreadcrumbs: ConnectionBreadcrumbs },
  component: ConnectionLayout,
})

function ConnectionBreadcrumbs() {
  const { connectionId } = Route.useParams()
  const connection = useQuery(queryOptions.connections.inspect(connectionId))
  const name = connectionAccessDenied(connection.error) ? undefined : connection.data?.name

  return (
    <DashboardBreadcrumbs
      parent={
        <Link to="/connections" activeOptions={{ exact: true }}>
          Connections
        </Link>
      }
      current={name ?? 'Connection'}
    />
  )
}

function ConnectionLayout() {
  const { connectionId } = Route.useParams()
  const connection = useQuery(queryOptions.connections.inspect(connectionId))

  return (
    <PageMain>
      <div className="flex items-center gap-3">
        <ProviderLogo
          name={connection.data?.name}
          providerId={
            connection.data?.catalog?.applied.origin === 'bundled'
              ? connection.data.catalog.applied.providerId
              : undefined
          }
        />
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Connection
          </p>
          <p className="mt-2 break-words text-2xl font-semibold tracking-tight">
            {connection.data?.name ?? 'Connection'}
          </p>
        </div>
      </div>
      <PageNavigation aria-label="Connection navigation">
        {(
          [
            ['/connections/$connectionId', 'Overview'],
            ['/connections/$connectionId/authentication', 'Authentication'],
            ['/connections/$connectionId/tools', 'Tools'],
            ['/connections/$connectionId/settings', 'Settings'],
          ] as const
        ).map(([to, label]) => {
          return (
            <Link
              key={to}
              to={to}
              params={{ connectionId }}
              activeOptions={{
                exact: to !== '/connections/$connectionId/tools',
              }}
              activeProps={{ 'data-active': '' }}
              className={tabsTriggerClassName}
            >
              {label}
            </Link>
          )
        })}
      </PageNavigation>
      <Outlet />
    </PageMain>
  )
}
