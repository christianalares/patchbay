import { queryOptions } from '@tanstack/react-query'
import {
  type ConnectionWorkspace,
  connectionQueryKey,
  workspaceConnectionMeta,
} from '../lib/connection-workspace'
import { unwrapRequestResult } from '../lib/request-result'
import { serverFns } from '../server-fns'

export function list(scope?: ConnectionWorkspace) {
  return queryOptions({
    queryKey: connectionQueryKey(scope),
    meta: { protected: true, ...workspaceConnectionMeta(scope) },
    retry: false,
    queryFn: async () => {
      const result = await serverFns.connections.list({ data: scope })

      return unwrapRequestResult(result)
    },
  })
}
export function inspect(id: string, scope?: ConnectionWorkspace) {
  return queryOptions({
    queryKey: [...connectionQueryKey(scope), id],
    meta: { protected: true, ...workspaceConnectionMeta(scope) },
    retry: false,
    queryFn: async () => {
      const result = await serverFns.connections.inspect({
        data: { scope, input: { id } },
      })

      return unwrapRequestResult(result)
    },
  })
}

export function restoreReview(id: string, scope: ConnectionWorkspace) {
  return queryOptions({
    queryKey: [...connectionQueryKey(scope), id, 'restore-review'],
    meta: { protected: true, ...workspaceConnectionMeta(scope) },
    retry: false,
    queryFn: async () => {
      const result = await serverFns.connections.restoreReview({
        data: { scope, input: { id } },
      })

      return unwrapRequestResult(result)
    },
  })
}
