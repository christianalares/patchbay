import { queryOptions } from '@tanstack/react-query'
import {
  type ConnectionWorkspace,
  connectionQueryKey,
  workspaceConnectionMeta,
} from '../lib/connection-workspace'
import { unwrapRequestResult } from '../lib/request-result'
import { serverFns } from '../server-fns'
export function library(scope?: ConnectionWorkspace) {
  return queryOptions({
    queryKey: [...connectionQueryKey(scope), 'app-library'],
    meta: { protected: true, ...workspaceConnectionMeta(scope) },
    retry: false,
    queryFn: async ({ signal }) => {
      const response = await serverFns.catalog.library({ data: scope, signal })
      return unwrapRequestResult(response)
    },
  })
}
