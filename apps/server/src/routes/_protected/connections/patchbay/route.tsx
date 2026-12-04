import { builtInPatchbayConnection } from '@patchbay/contracts'
import { createFileRoute, Link, Outlet } from '@tanstack/react-router'
import { PageHeading } from '../../../../components/dashboard/page-heading'
import { PageNavigation } from '../../../../components/dashboard/page-navigation'
import { PageMain } from '../../../../components/page'
import { ProviderLogo } from '../../../../components/provider-logo'
import { Badge } from '../../../../components/ui/badge'
import { tabsTriggerClassName } from '../../../../components/ui/tabs'
import { unwrapOwnerResult } from '../../../../lib/owner-client'
import { serverFns } from '../../../../server-fns'

export const Route = createFileRoute('/_protected/connections/patchbay')({
  loader: async ({ context }) => {
    const personalId = context.personalWorkspace?.id
    const result = await serverFns.connections.builtIn(
      personalId ? { data: { personalId, workspaceId: personalId } } : {},
    )

    return unwrapOwnerResult(result)
  },
  component: BuiltInPatchbayLayout,
})

function BuiltInPatchbayLayout() {
  return (
    <PageMain>
      <Link to="/connections" className="text-sm text-muted-foreground hover:underline">
        ← Connections
      </Link>
      <div className="flex items-center gap-3">
        <ProviderLogo />
        <PageHeading
          title={builtInPatchbayConnection.name}
          badge={<Badge variant="secondary">Built-in</Badge>}
        />
      </div>
      <PageNavigation aria-label="Patchbay navigation">
        <Link
          to="/connections/patchbay"
          activeOptions={{ exact: true }}
          activeProps={{ 'data-active': '' }}
          className={tabsTriggerClassName}
        >
          Overview
        </Link>
        <Link
          to="/connections/patchbay/tools"
          activeProps={{ 'data-active': '' }}
          className={tabsTriggerClassName}
        >
          Tools
        </Link>
      </PageNavigation>
      <Outlet />
    </PageMain>
  )
}
