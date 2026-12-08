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
