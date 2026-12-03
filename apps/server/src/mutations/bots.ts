import { type MutationFunctionContext, mutationOptions } from '@tanstack/react-query'
import {
  type ConnectionWorkspace,
  workspaceAccessDenied,
  workspaceConnectionMeta,
} from '../lib/connection-workspace'
import { clearDeniedWorkspaceQueries } from '../lib/protected-cache'
import { unwrapRequestResult } from '../lib/request-result'
import { queryOptions } from '../queries'
import { type inputValidators, serverFns } from '../server-fns'

const headers = { 'X-Patchbay-Request': '1' }
export type BotTokenDelivery = Extract<
  Awaited<ReturnType<typeof serverFns.bots.issue>>,
  { ok: true }
>['data']
type BeginDelivery = () => (delivery: BotTokenDelivery) => void

function refreshTokenList(scope: ConnectionWorkspace) {
  return (
    _data: unknown,
    { botId }: { botId: string },
    _result: unknown,
    context: MutationFunctionContext,
  ) => context.client.invalidateQueries(queryOptions.bots.inspect(botId, scope))
}

export function create(personalId: string) {
  return mutationOptions({
    gcTime: 0,
    mutationFn: async ({
      workspaceId,
      ...input
    }: typeof inputValidators.bots.create._input & { workspaceId: string }) => {
      const response = await serverFns.bots.create({
        data: { scope: { personalId, workspaceId }, input },
        headers,
      })

      return unwrapRequestResult(response)
    },
    onSuccess: (_data, { workspaceId }, _result, { client }) => {
      return client.invalidateQueries(queryOptions.bots.list({ personalId, workspaceId }))
    },
    onError: (error, { workspaceId }, _result, { client }) => {
      if (workspaceAccessDenied(error)) {
        clearDeniedWorkspaceQueries(client, personalId, workspaceId)
      }
    },
  })
}

export function issue(scope: ConnectionWorkspace, beginDelivery: BeginDelivery) {
  return mutationOptions({
    gcTime: 0,
    retry: false,
    networkMode: 'always',
    meta: workspaceConnectionMeta(scope),
    mutationFn: async (input: typeof inputValidators.bots.issue._input) => {
      const deliver = beginDelivery()
      const response = await serverFns.bots.issue({
        data: { scope, input },
        headers,
      })
      // Deliver the secret to the mounted page without caching it as mutation data.
      deliver(unwrapRequestResult(response))
    },
    onSuccess: refreshTokenList(scope),
  })
}

export function rotate(scope: ConnectionWorkspace, beginDelivery: BeginDelivery) {
  return mutationOptions({
    gcTime: 0,
    retry: false,
    networkMode: 'always',
    meta: workspaceConnectionMeta(scope),
    mutationFn: async (input: typeof inputValidators.bots.rotate._input) => {
      const deliver = beginDelivery()
      const response = await serverFns.bots.rotate({
        data: { scope, input },
        headers,
      })
      deliver(unwrapRequestResult(response))
    },
    onSuccess: refreshTokenList(scope),
  })
}

export function revoke(scope: ConnectionWorkspace) {
  return mutationOptions({
    gcTime: 0,
    meta: workspaceConnectionMeta(scope),
    mutationFn: async (input: typeof inputValidators.bots.revoke._input) => {
      const response = await serverFns.bots.revoke({
        data: { scope, input },
        headers,
      })

      return unwrapRequestResult(response)
    },
    onSuccess: refreshTokenList(scope),
  })
}
