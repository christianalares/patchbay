import type { dataTagSymbol } from '@tanstack/react-query'
import * as accessGroups from './access-groups'
import * as activity from './activity'
import * as backup from './backup'
import * as botConnectionGrants from './bot-connection-grants'
import * as bots from './bots'
import * as catalog from './catalog'
import * as connections from './connections'
import * as consumer from './consumer'
import * as identity from './identity'
import { status } from './installation'
import * as invitations from './invitations'
import * as management from './management'
import * as memberConnectionGrants from './member-connection-grants'
import { current } from './owner'
import * as slackLogin from './slack-login'
import * as toolPolicies from './tool-policies'
import * as upstreamOAuth from './upstream-oauth'
import * as workspaces from './workspaces'

export const queryOptions = {
  slackLogin,
  backup,
  bots,
  botConnectionGrants,
  catalog,
  upstreamOAuth,
  activity,
  consumer,
  toolPolicies,
  accessGroups,
  connections,
  identity,
  invitations,
  workspaces,
  management,
  memberConnectionGrants,
  installation: { status },
  owner: { current },
}
export type QueryInput = {
  botConnectionGrants: {
    matrix: Parameters<typeof botConnectionGrants.matrix>
  }
  bots: {
    list: Parameters<typeof bots.list>
    inspect: Parameters<typeof bots.inspect>
  }
  memberConnectionGrants: {
    matrix: Parameters<typeof memberConnectionGrants.matrix>
  }
  invitations: {
    inspect: Parameters<typeof invitations.inspect>
    list: Parameters<typeof invitations.list>
  }
  slackLogin: { status: Parameters<typeof slackLogin.status> }
  backup: { status: Parameters<typeof backup.status> }
  catalog: {
    library: Parameters<typeof catalog.library>
    browse: Parameters<typeof catalog.browse>
    providerOptions: Parameters<typeof catalog.providerOptions>
    updateAttempt: Parameters<typeof catalog.updateAttempt>
  }
  upstreamOAuth: {
    preview: Parameters<typeof upstreamOAuth.preview>
    guidance: Parameters<typeof upstreamOAuth.guidance>
  }
  activity: { list: Parameters<typeof activity.list>; recent: Parameters<typeof activity.recent> }
  toolPolicies: { inventory: Parameters<typeof toolPolicies.inventory> }
  consumer: {
    registrations: Parameters<typeof consumer.registrations>
    personalAuthorizations: Parameters<typeof consumer.personalAuthorizations>
    clientGrantEditor: Parameters<typeof consumer.clientGrantEditor>
  }
  accessGroups: {
    list: Parameters<typeof accessGroups.list>
    inspect: Parameters<typeof accessGroups.inspect>
    authorizations: Parameters<typeof accessGroups.authorizations>
  }
  management: { list: Parameters<typeof management.list> }
  connections: {
    slackApp: Parameters<typeof connections.slackApp>
    oauthStatus: Parameters<typeof connections.oauthStatus>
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
  owner: { current: Parameters<typeof current> }
}
export type QueryOutput = {
  botConnectionGrants: {
    matrix: ReturnType<typeof botConnectionGrants.matrix>['queryKey'][typeof dataTagSymbol]
  }
  bots: {
    list: ReturnType<typeof bots.list>['queryKey'][typeof dataTagSymbol]
    inspect: ReturnType<typeof bots.inspect>['queryKey'][typeof dataTagSymbol]
  }
  memberConnectionGrants: {
    matrix: ReturnType<typeof memberConnectionGrants.matrix>['queryKey'][typeof dataTagSymbol]
  }
  invitations: {
    inspect: ReturnType<typeof invitations.inspect>['queryKey'][typeof dataTagSymbol]
    list: ReturnType<typeof invitations.list>['queryKey'][typeof dataTagSymbol]
  }
  slackLogin: {
    status: ReturnType<typeof slackLogin.status>['queryKey'][typeof dataTagSymbol]
  }
  backup: {
    status: ReturnType<typeof backup.status>['queryKey'][typeof dataTagSymbol]
  }
  catalog: {
    library: ReturnType<typeof catalog.library>['queryKey'][typeof dataTagSymbol]
    browse: ReturnType<typeof catalog.browse>['queryKey'][typeof dataTagSymbol]
    providerOptions: ReturnType<typeof catalog.providerOptions>['queryKey'][typeof dataTagSymbol]
    updateAttempt: ReturnType<typeof catalog.updateAttempt>['queryKey'][typeof dataTagSymbol]
  }
  upstreamOAuth: {
    guidance: ReturnType<typeof upstreamOAuth.guidance>['queryKey'][typeof dataTagSymbol]
    preview: ReturnType<typeof upstreamOAuth.preview>['queryKey'][typeof dataTagSymbol]
  }
  activity: {
    recent: ReturnType<typeof activity.recent>['queryKey'][typeof dataTagSymbol]
    list: ReturnType<typeof activity.list>['queryKey'][typeof dataTagSymbol]
  }
  toolPolicies: {
    inventory: ReturnType<typeof toolPolicies.inventory>['queryKey'][typeof dataTagSymbol]
  }
  consumer: {
    registrations: ReturnType<typeof consumer.registrations>['queryKey'][typeof dataTagSymbol]
    personalAuthorizations: ReturnType<
      typeof consumer.personalAuthorizations
    >['queryKey'][typeof dataTagSymbol]
    clientGrantEditor: ReturnType<
      typeof consumer.clientGrantEditor
    >['queryKey'][typeof dataTagSymbol]
  }
  accessGroups: {
    authorizations: ReturnType<typeof accessGroups.authorizations>['queryKey'][typeof dataTagSymbol]
    list: ReturnType<typeof accessGroups.list>['queryKey'][typeof dataTagSymbol]
    inspect: ReturnType<typeof accessGroups.inspect>['queryKey'][typeof dataTagSymbol]
  }
  management: {
    list: ReturnType<typeof management.list>['queryKey'][typeof dataTagSymbol]
  }
  connections: {
    slackApp: ReturnType<typeof connections.slackApp>['queryKey'][typeof dataTagSymbol]
    slackCliProfiles: ReturnType<
      typeof connections.slackCliProfiles
    >['queryKey'][typeof dataTagSymbol]
    oauthStatus: ReturnType<typeof connections.oauthStatus>['queryKey'][typeof dataTagSymbol]
    list: ReturnType<typeof connections.list>['queryKey'][typeof dataTagSymbol]
    inspect: ReturnType<typeof connections.inspect>['queryKey'][typeof dataTagSymbol]
  }
  owner: {
    current: ReturnType<typeof current>['queryKey'][typeof dataTagSymbol]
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
