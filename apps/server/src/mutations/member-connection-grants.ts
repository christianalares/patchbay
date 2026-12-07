import type {
  memberConnectionGrantSaveSchema,
  memberConnectionGrantTargetSchema,
} from '@patchbay/contracts'
import { type MutationFunctionContext, mutationOptions } from '@tanstack/react-query'
import { type ConnectionWorkspace, workspaceConnectionMeta } from '../lib/connection-workspace'
import { unwrapRequestResult } from '../lib/request-result'
import { queryOptions } from '../queries'
import { serverFns } from '../server-fns'

const headers = { 'X-Patchbay-Request': '1' }

function refresh(scope: ConnectionWorkspace) {
  return (
    _data: unknown,
    input: Pick<typeof memberConnectionGrantTargetSchema._input, 'connectionId'>,
    _result: unknown,
    context: MutationFunctionContext,
  ) => {
    return Promise.all([
      context.client.invalidateQueries(
        queryOptions.memberConnectionGrants.matrix(input.connectionId, scope),
      ),
      context.client.invalidateQueries({ ...queryOptions.connections.list(scope), exact: true }),
      context.client.invalidateQueries(
        queryOptions.consumer.clientGrantEditor({
          personalId: scope.personalId,
          connectionId: input.connectionId,
        }),
      ),
    ])
  }
}

export function save(scope: ConnectionWorkspace) {
  return mutationOptions({
    gcTime: 0,
    meta: workspaceConnectionMeta(scope),
    mutationFn: async (input: typeof memberConnectionGrantSaveSchema._input) => {
      const result = await serverFns.memberConnectionGrants.save({
        data: { scope, input },
        headers,
      })

      return unwrapRequestResult(result)
    },
    onSuccess: refresh(scope),
  })
}

export function remove(scope: ConnectionWorkspace) {
  return mutationOptions({
    gcTime: 0,
    meta: workspaceConnectionMeta(scope),
    mutationFn: async (input: typeof memberConnectionGrantTargetSchema._input) => {
      const result = await serverFns.memberConnectionGrants.remove({
        data: { scope, input },
        headers,
      })

      return unwrapRequestResult(result)
    },
    onSuccess: refresh(scope),
  })
}
