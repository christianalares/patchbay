import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { AllConnections } from '../../../components/workspaces/all-connections'

export const Route = createFileRoute('/_protected/connections/')({
  validateSearch: z.object({
    upstreamAttempt: z.uuid().optional(),
    catalogUpdate: z.uuid().optional(),
    connection: z.uuid().optional(),
    workspace: z.uuid().optional(),
  }),
  component: Screen,
})

function Screen() {
  const { personalWorkspace } = Route.useRouteContext()
  const { workspace } = Route.useSearch()
  const navigate = Route.useNavigate()

  return (
    <AllConnections
      key={personalWorkspace.id}
      personalId={personalWorkspace.id}
      workspaceId={workspace}
      onWorkspaceChange={(workspace) => void navigate({ search: { workspace } })}
    />
  )
}
