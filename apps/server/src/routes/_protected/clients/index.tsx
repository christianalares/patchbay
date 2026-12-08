import { createFileRoute } from '@tanstack/react-router'
import { PersonalClients } from '../../../components/consumer/personal-clients'
import { PageHeading } from '../../../components/dashboard/page-heading'
import { PageMain } from '../../../components/page'

export const Route = createFileRoute('/_protected/clients/')({
  component: Clients,
})

function Clients() {
  const { personalWorkspace } = Route.useRouteContext()

  return (
    <PageMain key={personalWorkspace.id}>
      <PageHeading
        title="Clients"
        description="Authorize interactive apps and unattended automations through OAuth in your browser. Clients with refresh support can continue unattended."
      />
      <PersonalClients personalId={personalWorkspace.id} />
    </PageMain>
  )
}
