import * as catalog from './catalog'
import * as connections from './connections'
import * as consumer from './consumer'
import * as identity from './identity'
import * as invitations from './invitations'
import * as memberConnectionGrants from './member-connection-grants'
import * as skills from './skills'
import * as upstreamOAuth from './upstream-oauth'
import * as workspaces from './workspaces'

export const mutationOptions = {
  identity,
  invitations,
  workspaces,
  catalog,
  upstreamOAuth,
  consumer,
  connections,
  memberConnectionGrants,
  skills,
}
export type MutationInput = {
  skills: {
    [K in keyof typeof skills]: Parameters<
      NonNullable<ReturnType<(typeof skills)[K]>['mutationFn']>
    >[0]
  }
  memberConnectionGrants: {
    [K in keyof typeof memberConnectionGrants]: Parameters<
      NonNullable<ReturnType<(typeof memberConnectionGrants)[K]>['mutationFn']>
    >[0]
  }
  invitations: {
    [K in keyof typeof invitations]: Parameters<
      NonNullable<ReturnType<(typeof invitations)[K]>['mutationFn']>
    >[0]
  }
  workspaces: {
    [K in keyof typeof workspaces]: Parameters<
      NonNullable<ReturnType<(typeof workspaces)[K]>['mutationFn']>
    >[0]
  }
  identity: {
    [K in keyof typeof identity]: Parameters<
      NonNullable<ReturnType<(typeof identity)[K]>['mutationFn']>
    >[0]
  }
  catalog: {
    [K in keyof typeof catalog]: Parameters<
      NonNullable<ReturnType<(typeof catalog)[K]>['mutationFn']>
    >[0]
  }
  consumer: {
    [K in keyof typeof consumer]: Parameters<
      NonNullable<ReturnType<(typeof consumer)[K]>['mutationFn']>
    >[0]
  }
  connections: {
    [K in keyof typeof connections]: Parameters<
      NonNullable<ReturnType<(typeof connections)[K]>['mutationFn']>
    >[0]
  }
}
export type MutationOutput = {
  skills: {
    [K in keyof typeof skills]: Awaited<
      ReturnType<NonNullable<ReturnType<(typeof skills)[K]>['mutationFn']>>
    >
  }
  memberConnectionGrants: {
    [K in keyof typeof memberConnectionGrants]: Awaited<
      ReturnType<NonNullable<ReturnType<(typeof memberConnectionGrants)[K]>['mutationFn']>>
    >
  }
  invitations: {
    [K in keyof typeof invitations]: Awaited<
      ReturnType<NonNullable<ReturnType<(typeof invitations)[K]>['mutationFn']>>
    >
  }
  workspaces: {
    [K in keyof typeof workspaces]: Awaited<
      ReturnType<NonNullable<ReturnType<(typeof workspaces)[K]>['mutationFn']>>
    >
  }
  identity: {
    [K in keyof typeof identity]: Awaited<
      ReturnType<NonNullable<ReturnType<(typeof identity)[K]>['mutationFn']>>
    >
  }
  catalog: {
    [K in keyof typeof catalog]: Awaited<
      ReturnType<NonNullable<ReturnType<(typeof catalog)[K]>['mutationFn']>>
    >
  }
  consumer: {
    [K in keyof typeof consumer]: Awaited<
      ReturnType<NonNullable<ReturnType<(typeof consumer)[K]>['mutationFn']>>
    >
  }
  connections: {
    [K in keyof typeof connections]: Awaited<
      ReturnType<NonNullable<ReturnType<(typeof connections)[K]>['mutationFn']>>
    >
  }
}
