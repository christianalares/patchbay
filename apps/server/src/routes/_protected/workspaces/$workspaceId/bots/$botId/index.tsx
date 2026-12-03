import { botIdSchema } from '@patchbay/contracts'
import { createFileRoute, notFound } from '@tanstack/react-router'
import { BotDetails } from '../../../../../../components/workspaces/bot-details'

export const Route = createFileRoute('/_protected/workspaces/$workspaceId/bots/$botId/')({
  beforeLoad: ({ context, params }) => {
    if (
      !context.selectedWorkspace.capabilities.bots ||
      !botIdSchema.safeParse({ botId: params.botId }).success
    ) {
      throw notFound()
    }
  },
  component: Screen,
})

function Screen() {
  const { botId } = Route.useParams()
  const { personalId, selectedWorkspace } = Route.useRouteContext()

  if (selectedWorkspace.kind === 'shared' && selectedWorkspace.role === 'member') {
    return <p role="alert">Workspace Owners and Admins manage Shared Bots.</p>
  }

  const scope = { personalId, workspaceId: selectedWorkspace.id }

  return (
    <BotDetails
      key={`${personalId}:${scope.workspaceId}:${botId}`}
      scope={scope}
      workspaceName={selectedWorkspace.name}
      botId={botId}
    />
  )
}
