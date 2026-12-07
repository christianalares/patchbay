import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useContext } from 'react'
import {
  ConnectionWorkspaceContext,
  useConnectionWorkspace,
} from '../../../../../../../components/connections/connection-workspace'
import { ClientConnectionGrants } from '../../../../../../../components/consumer/client-connection-grants'
import {
  BotConnectionAccess,
  MemberConnectionAccess,
} from '../../../../../../../components/workspaces/connection-access-matrix'

import { queryOptions } from '../../../../../../../queries'

export const Route = createFileRoute(
  '/_protected/workspaces/$workspaceId/connections/$connectionId/access/',
)({ component: Screen })

function Screen() {
  const { connectionId } = Route.useParams()
  const scope = useContext(ConnectionWorkspaceContext)
  const workspace = useConnectionWorkspace()
  const connection = useQuery(queryOptions.connections.inspect(connectionId, workspace))

  if (!scope) {
    return null
  }

  const { workspaceId, personalId } = scope

  return (
    <div className="space-y-6" key={`${personalId}:${connectionId}`}>
      {scope.manage && scope.kind === 'shared' && (
        <MemberConnectionAccess connectionId={connectionId} scope={{ workspaceId, personalId }} />
      )}
      {scope.manage && connection.data?.botGrantsAvailable && (
        <BotConnectionAccess connectionId={connectionId} scope={{ workspaceId, personalId }} />
      )}
      <ClientConnectionGrants target={{ personalId, connectionId }} />
    </div>
  )
}
