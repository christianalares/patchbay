import { queryOptions } from '@tanstack/react-query'
import { type ConnectionWorkspace, workspaceConnectionMeta } from '../lib/connection-workspace'
import { unwrapRequestResult } from '../lib/request-result'
import { serverFns } from '../server-fns'

export function recent(scope: ConnectionWorkspace) {
  return queryOptions({
    queryKey: ['workspaces', scope.personalId, 'activity', scope.workspaceId],
    meta: { protected: true, ...workspaceConnectionMeta(scope) },
    gcTime: 0,
    staleTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      const response = await serverFns.activity.recent({ data: scope, signal })
      return unwrapRequestResult(response)
    },
  })
}
