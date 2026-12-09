import { DashboardBreadcrumbLink, DashboardBreadcrumbs } from '../dashboard/dashboard-breadcrumbs'

export function ConnectionsBreadcrumbs({
  current,
  workspaceId,
}: {
  current: string
  workspaceId?: string | undefined
}) {
  return (
    <DashboardBreadcrumbs
      ancestors={
        <DashboardBreadcrumbLink to="/connections" search={{ workspace: workspaceId }}>
          Connections
        </DashboardBreadcrumbLink>
      }
      current={current}
    />
  )
}
