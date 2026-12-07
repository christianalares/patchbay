import { createFileRoute } from '@tanstack/react-router'
import { useContext } from 'react'
import { ConnectionWorkspaceContext } from '../../../../../../../components/connections/connection-workspace'
import { ClientConnectionGrants } from '../../../../../../../components/consumer/client-connection-grants'
import { MemberConnectionAccess } from '../../../../../../../components/workspaces/connection-access-matrix'

export const Route = createFileRoute(
  '/_protected/workspaces/$workspaceId/connections/$connectionId/access/',
)({ component: Screen })

function Screen() {
  const { connectionId } = Route.useParams()
  const scope = useContext(ConnectionWorkspaceContext)

  if (!scope) {
    return null
  }

  const { workspaceId, personalId } = scope

  return (
    <div className="space-y-6" key={`${personalId}:${connectionId}`}>
      {scope.manage && scope.kind === 'shared' && (
        <MemberConnectionAccess connectionId={connectionId} scope={{ workspaceId, personalId }} />
      )}
      <ClientConnectionGrants target={{ personalId, connectionId }} />
    </div>
  )
}
