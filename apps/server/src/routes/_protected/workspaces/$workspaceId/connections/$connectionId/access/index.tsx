import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { useContext } from 'react'
import {
  ConnectionWorkspaceContext,
  useConnectionWorkspace,
} from '../../../../../../../components/connections/connection-workspace'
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

  if (!scope?.manage) {
    return <p role="alert">Workspace Owners and Admins manage Shared Connection Grants.</p>
  }

  if (scope.kind === 'personal' && connection.data?.botGrantsAvailable === false) {
    return (
      <section className="space-y-2" aria-label="Personal Connection access">
        <h2 className="font-semibold">Personal Connection access</h2>
        <p className="text-sm text-muted-foreground">
          Your authorized clients can use this Connection through your Personal Workspace. Manage
          their Workspace access in{' '}
          <Link to="/clients" className="underline">
            Clients
          </Link>
          .
        </p>
      </section>
    )
  }

  const { workspaceId, personalId } = scope

  return (
    <div className="space-y-6" key={`${personalId}:${connectionId}`}>
      {scope.kind === 'shared' && (
        <MemberConnectionAccess connectionId={connectionId} scope={{ workspaceId, personalId }} />
      )}
      {connection.data?.botGrantsAvailable && (
        <BotConnectionAccess connectionId={connectionId} scope={{ workspaceId, personalId }} />
      )}
    </div>
  )
}
