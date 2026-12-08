import { personalWorkspaceName } from '@patchbay/contracts'
import { workspaceAccessDenied } from '../../lib/connection-workspace'
import { RequestResultError } from '../../lib/request-result'
import type { QueryInput, QueryOutput } from '../../queries'

export type ClientGrantTarget = QueryInput['consumer']['clientGrantEditor'][0]
export type ClientGrantEditor = QueryOutput['consumer']['clientGrantEditor']

type Client = ClientGrantEditor['clients'][number]
export type ClientGrantRow = {
  client: Pick<Client, 'id' | 'label'>
  grant: Client['grants'][number]
  connection: ClientGrantEditor['connections'][number]
}

export function grantRows({ clients, connections }: ClientGrantEditor): ClientGrantRow[] {
  const byId = new Map(connections.map((connection) => [connection.id, connection]))

  return clients.flatMap(({ id, label, grants }) => {
    return grants.flatMap((grant) => {
      const connection = byId.get(grant.connectionId)

      return connection ? [{ client: { id, label }, grant, connection }] : []
    })
  })
}

export function hasClientGrant({ grant }: ClientGrantRow) {
  return grant.selected.length > 0 || grant.unavailableToolIds.length > 0
}

export function clientGrantWorkspaceLabel(workspaceName: string | null) {
  if (workspaceName === personalWorkspaceName) {
    return `${workspaceName} (Shared)`
  }
  return workspaceName ?? personalWorkspaceName
}

export function clientGrantAccessDenied(error: unknown) {
  return (
    workspaceAccessDenied(error) ||
    (error instanceof RequestResultError && error.code === 'CLIENT_AUTHORIZATION_UNAVAILABLE')
  )
}
