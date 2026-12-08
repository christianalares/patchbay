import type { MutationFunctionContext } from '@tanstack/react-query'
import { type ConnectionWorkspace, workspaceConnectionMeta } from '../lib/connection-workspace'
import { queryOptions } from '../queries'

export const connectionMutationDefaults = {
  gcTime: 0,
  onSuccess: async (
    _data: unknown,
    _input: unknown,
    _result: unknown,
    context: MutationFunctionContext,
  ) => {
    await context.client.invalidateQueries(queryOptions.connections.list())
  },
}

export function connectionMutations(scope?: ConnectionWorkspace) {
  if (!scope) {
    return connectionMutationDefaults
  }

  return {
    gcTime: 0,
    meta: workspaceConnectionMeta(scope),
    onSuccess: async (
      _data: unknown,
      _input: unknown,
      _result: unknown,
      context: MutationFunctionContext,
    ) => {
      await context.client.invalidateQueries(queryOptions.connections.list(scope))
    },
  }
}
