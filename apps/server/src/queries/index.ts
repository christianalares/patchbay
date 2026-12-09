import type { dataTagSymbol } from '@tanstack/react-query'
import * as activity from './activity'
import * as catalog from './catalog'
import * as connections from './connections'
import * as consumer from './consumer'
import * as identity from './identity'
import { status } from './installation'
import * as invitations from './invitations'
import * as memberConnectionGrants from './member-connection-grants'
import * as skills from './skills'
import * as upstreamOAuth from './upstream-oauth'
import * as workspaces from './workspaces'

export const queryOptions = {
  catalog,
  activity,
  upstreamOAuth,
  consumer,
  skills,
  connections,
  identity,
  invitations,
  workspaces,
  memberConnectionGrants,
  installation: { status },
}
export type QueryInput = {
  skills: { library: Parameters<typeof skills.library> }
  memberConnectionGrants: {
    matrix: Parameters<typeof memberConnectionGrants.matrix>
  }
  invitations: {
    inspect: Parameters<typeof invitations.inspect>
    list: Parameters<typeof invitations.list>
  }
  catalog: {
    library: Parameters<typeof catalog.library>
  }
  activity: { recent: Parameters<typeof activity.recent> }
  consumer: {
    personalAuthorizations: Parameters<typeof consumer.personalAuthorizations>
    clientGrantEditor: Parameters<typeof consumer.clientGrantEditor>
  }
  connections: {
    list: Parameters<typeof connections.list>
    inspect: Parameters<typeof connections.inspect>
  }
  installation: { status: Parameters<typeof status> }
  identity: {
    workspace: Parameters<typeof identity.workspace>
    operatorConfirmation: Parameters<typeof identity.operatorConfirmation>
  }
  workspaces: {
    list: Parameters<typeof workspaces.list>
    inspect: Parameters<typeof workspaces.inspect>
    members: Parameters<typeof workspaces.members>
  }
}
export type QueryOutput = {
  skills: { library: ReturnType<typeof skills.library>['queryKey'][typeof dataTagSymbol] }
  memberConnectionGrants: {
    matrix: ReturnType<typeof memberConnectionGrants.matrix>['queryKey'][typeof dataTagSymbol]
  }
  invitations: {
    inspect: ReturnType<typeof invitations.inspect>['queryKey'][typeof dataTagSymbol]
    list: ReturnType<typeof invitations.list>['queryKey'][typeof dataTagSymbol]
  }
  catalog: {
    library: ReturnType<typeof catalog.library>['queryKey'][typeof dataTagSymbol]
  }
  activity: {
    recent: ReturnType<typeof activity.recent>['queryKey'][typeof dataTagSymbol]
  }
  consumer: {
    personalAuthorizations: ReturnType<
      typeof consumer.personalAuthorizations
    >['queryKey'][typeof dataTagSymbol]
    clientGrantEditor: ReturnType<
      typeof consumer.clientGrantEditor
    >['queryKey'][typeof dataTagSymbol]
  }
  connections: {
    list: ReturnType<typeof connections.list>['queryKey'][typeof dataTagSymbol]
    inspect: ReturnType<typeof connections.inspect>['queryKey'][typeof dataTagSymbol]
  }
  identity: {
    workspace: ReturnType<typeof identity.workspace>['queryKey'][typeof dataTagSymbol]
    operatorConfirmation: ReturnType<
      typeof identity.operatorConfirmation
    >['queryKey'][typeof dataTagSymbol]
  }
  installation: {
    status: ReturnType<typeof status>['queryKey'][typeof dataTagSymbol]
  }
  workspaces: {
    list: ReturnType<typeof workspaces.list>['queryKey'][typeof dataTagSymbol]
    members: ReturnType<typeof workspaces.members>['queryKey'][typeof dataTagSymbol]
    inspect: ReturnType<typeof workspaces.inspect>['queryKey'][typeof dataTagSymbol]
  }
}
