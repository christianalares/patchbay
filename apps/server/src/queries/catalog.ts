import { queryOptions } from '@tanstack/react-query'
import {
  type ConnectionWorkspace,
  connectionQueryKey,
  workspaceConnectionMeta,
} from '../lib/connection-workspace'
import { unwrapOwnerResult } from '../lib/owner-client'
import { serverFns } from '../server-fns'
export function providerOptions(scope?: ConnectionWorkspace) {
  return queryOptions({
    queryKey: scope ? [...connectionQueryKey(scope), 'catalog'] : ['catalog', 'providers'],
    meta: { protected: true, ...workspaceConnectionMeta(scope) },
    retry: false,
    queryFn: async () => {
      const response = await serverFns.catalog.providerOptions({ data: scope })

      return unwrapOwnerResult(response)
    },
  })
}

export function browse() {
  return queryOptions({
    queryKey: ['catalog'],
    meta: { protected: true },
    retry: false,
    queryFn: async () => {
      const response = await serverFns.catalog.browse()

      return unwrapOwnerResult(response)
    },
  })
}

export function updateAttempt(id: string, attemptId: string) {
  return queryOptions({
    queryKey: ['catalog', 'updates', id, attemptId],
    meta: { protected: true },
    retry: false,
    enabled: !!attemptId,
    queryFn: async () => {
      const response = await serverFns.catalog.updateAttempt({
        data: { id, attemptId },
      })

      return unwrapOwnerResult(response)
    },
  })
}

export function library(scope?: ConnectionWorkspace) {
  return queryOptions({
    queryKey: [...connectionQueryKey(scope), 'app-library'],
    meta: { protected: true, ...workspaceConnectionMeta(scope) },
    retry: false,
    queryFn: async ({ signal }) => {
      const response = await serverFns.catalog.library({ data: scope, signal })
      return unwrapOwnerResult(response)
    },
  })
}
