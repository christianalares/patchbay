import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ClientConnectionGrants } from '../../../../../components/consumer/client-connection-grants'
import {
  type ClientGrantTarget,
  clientGrantAccessDenied,
} from '../../../../../components/consumer/client-grant-data'
import { DashboardBreadcrumbs } from '../../../../../components/dashboard/dashboard-breadcrumbs'
import { PageMain } from '../../../../../components/page'
import { queryOptions } from '../../../../../queries'

export const Route = createFileRoute('/_protected/clients/$authorizationId/access/')({
  staticData: { headerBreadcrumbs: ClientBreadcrumbs },
  component: Screen,
})

function ClientBreadcrumbs() {
  const { personalWorkspace } = Route.useRouteContext()
  const { authorizationId } = Route.useParams()

  return personalWorkspace ? (
    <ClientAccessBreadcrumbs target={{ personalId: personalWorkspace.id, authorizationId }} />
  ) : (
    <DashboardBreadcrumbs current="Clients" />
  )
}

function ClientAccessBreadcrumbs({ target }: { target: ClientGrantTarget }) {
  const access = useQuery(queryOptions.consumer.clientGrantEditor(target))
  const client = clientGrantAccessDenied(access.error) ? undefined : access.data?.clients[0]

  return (
    <DashboardBreadcrumbs
      parent={
        <Link to="/clients" activeOptions={{ exact: true }}>
          Clients
        </Link>
      }
      current={client?.label ?? 'Client tool access'}
    />
  )
}

function Screen() {
  const { personalWorkspace } = Route.useRouteContext()
  const { authorizationId } = Route.useParams()

  return (
    <PageMain>
      {personalWorkspace && (
        <ClientConnectionGrants
          key={`${personalWorkspace.id}:${authorizationId}`}
          target={{ personalId: personalWorkspace.id, authorizationId }}
        />
      )}
    </PageMain>
  )
}
