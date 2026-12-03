import { mutationOptions, type QueryClient } from '@tanstack/react-query'
import {
  type ConnectionWorkspace,
  connectionQueryKey,
  workspaceAccessDenied,
  workspaceConnectionMeta,
} from '../lib/connection-workspace'
import { clearDeniedWorkspaceQueries } from '../lib/protected-cache'
import { unwrapRequestResult } from '../lib/request-result'
import { queryOptions } from '../queries'
import { type inputValidators, serverFns } from '../server-fns'

const headers = { 'X-Patchbay-Request': '1' }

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

function refreshWorkspaceBots(client: QueryClient, scope: ConnectionWorkspace) {
  return Promise.all([
    client.invalidateQueries({ ...queryOptions.bots.list(scope), exact: true }),
    client.invalidateQueries({
      queryKey: connectionQueryKey(scope),
      predicate: (query) => query.queryKey.at(-1) === 'bot-access',
    }),
  ])
}

export function update(scope: ConnectionWorkspace) {
  return mutationOptions({
    meta: workspaceConnectionMeta(scope),
    mutationFn: async (input: typeof inputValidators.bots.update._input) => {
      const response = await serverFns.bots.update({
        data: { scope, input },
        headers,
      })

      return unwrapRequestResult(response)
    },
    onSuccess: ({ id, workspaceId }, _input, _result, { client }) => {
      const moved = workspaceId !== scope.workspaceId

      return Promise.all([
        refreshWorkspaceBots(client, scope),
        client.invalidateQueries({
          ...queryOptions.bots.inspect(id, scope),
          exact: true,
          refetchType: moved ? 'none' : 'active',
        }),
        ...(moved ? [refreshWorkspaceBots(client, { ...scope, workspaceId })] : []),
      ])
    },
  })
}

export function remove(scope: ConnectionWorkspace) {
  return mutationOptions({
    gcTime: 0,
    meta: workspaceConnectionMeta(scope),
    mutationFn: async (input: typeof inputValidators.bots.remove._input) => {
      const response = await serverFns.bots.remove({ data: { scope, input }, headers })

      return unwrapRequestResult(response)
    },
    onSuccess: (_data, { botId }, _result, { client }) => {
      return Promise.all([
        refreshWorkspaceBots(client, scope),
        client.invalidateQueries({
          ...queryOptions.bots.inspect(botId, scope),
          exact: true,
          refetchType: 'none',
        }),
      ])
    },
  })
}

export function issue(scope: ConnectionWorkspace, botId: string) {
  const bot = queryOptions.bots.inspect(botId, scope)

  return mutationOptions({
    mutationKey: bot.queryKey,
    gcTime: 0,
    retry: false,
    networkMode: 'always',
    meta: workspaceConnectionMeta(scope),
    mutationFn: async (input: Omit<typeof inputValidators.bots.issue._input, 'botId'>) => {
      const response = await serverFns.bots.issue({
        data: { scope, input: { ...input, botId } },
        headers,
      })
      return unwrapRequestResult(response)
    },
    onSuccess: (_data, _input, _result, { client }) => client.invalidateQueries(bot),
  })
}

export function rotate(scope: ConnectionWorkspace, botId: string) {
  const bot = queryOptions.bots.inspect(botId, scope)

  return mutationOptions({
    mutationKey: bot.queryKey,
    gcTime: 0,
    retry: false,
    networkMode: 'always',
    meta: workspaceConnectionMeta(scope),
    mutationFn: async (input: Omit<typeof inputValidators.bots.rotate._input, 'botId'>) => {
      const response = await serverFns.bots.rotate({
        data: { scope, input: { ...input, botId } },
        headers,
      })
      return unwrapRequestResult(response)
    },
    onSuccess: (_data, _input, _result, { client }) => client.invalidateQueries(bot),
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
    onSuccess: (_data, { botId }, _result, { client }) => {
      return client.invalidateQueries(queryOptions.bots.inspect(botId, scope))
    },
  })
}

export function deleteRevoked(scope: ConnectionWorkspace) {
  return mutationOptions({
    gcTime: 0,
    meta: workspaceConnectionMeta(scope),
    mutationFn: async (input: typeof inputValidators.bots.deleteRevoked._input) => {
      const response = await serverFns.bots.deleteRevoked({
        data: { scope, input },
        headers,
      })

      return unwrapRequestResult(response)
    },
    onSuccess: (_data, { botId }, _result, { client }) => {
      return client.invalidateQueries(queryOptions.bots.inspect(botId, scope))
    },
  })
}
