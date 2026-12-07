import { createFileRoute, Link } from '@tanstack/react-router'
import { ClientConnectionGrants } from '../../../../../components/consumer/client-connection-grants'
import { PageMain } from '../../../../../components/page'

export const Route = createFileRoute('/_protected/clients/$authorizationId/access/')({
  component: Screen,
})

function Screen() {
  const { personalWorkspace } = Route.useRouteContext()
  const { authorizationId } = Route.useParams()

  return (
    <PageMain>
      <Link to="/clients" className="text-sm text-muted-foreground hover:underline">
        ← Clients
      </Link>
      {personalWorkspace && (
        <ClientConnectionGrants
          key={`${personalWorkspace.id}:${authorizationId}`}
          target={{ personalId: personalWorkspace.id, authorizationId }}
        />
      )}
    </PageMain>
  )
}
