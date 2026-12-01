import type { activityListSchema } from '@patchbay/contracts'
import { queryOptions } from '@tanstack/react-query'
import { type ConnectionWorkspace, workspaceConnectionMeta } from '../lib/connection-workspace'
import { unwrapOwnerResult } from '../lib/owner-client'
import { serverFns } from '../server-fns'

export function list(input: typeof activityListSchema._input = {}) {
  return queryOptions({
    queryKey: ['activity', input],
    meta: { protected: true },
    retry: false,
    staleTime: 0,
    queryFn: async () => {
      const result = await serverFns.activity.list({ data: input })

      return unwrapOwnerResult(result)
    },
  })
}

export function recent(scope: ConnectionWorkspace) {
  return queryOptions({
    queryKey: ['workspaces', scope.personalId, 'activity', scope.workspaceId],
    meta: { protected: true, ...workspaceConnectionMeta(scope) },
    gcTime: 0,
    staleTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      const response = await serverFns.activity.recent({ data: scope, signal })
      return unwrapOwnerResult(response)
    },
  })
}
