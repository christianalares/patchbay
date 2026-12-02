import {
  bundledOAuthStatusSchema,
  upstreamOAuthGuidanceStatusSchema,
  upstreamOAuthPreviewSchema,
} from '@patchbay/contracts'
import { queryOptions } from '@tanstack/react-query'
import {
  type ConnectionWorkspace,
  connectionQueryKey,
  workspaceConnectionMeta,
} from '../lib/connection-workspace'
import { upstreamOAuthRequest } from '../lib/upstream-oauth-client'
export function preview(id: string, attemptId: string, scope?: ConnectionWorkspace) {
  return queryOptions({
    queryKey: scope
      ? [...connectionQueryKey(scope), id, 'attempt', attemptId]
      : ['upstream-oauth', id, attemptId],
    meta: { protected: true, ...workspaceConnectionMeta(scope) },
    retry: false,
    gcTime: 0,
    enabled: Boolean(attemptId),
    queryFn: () => {
      return upstreamOAuthRequest(
        id,
        `/attempts/${encodeURIComponent(attemptId)}`,
        upstreamOAuthPreviewSchema,
        undefined,
        scope,
      )
    },
  })
}

export function guidance(id = '', scope?: ConnectionWorkspace) {
  return queryOptions({
    queryKey: scope
      ? [...connectionQueryKey(scope), id, 'guidance']
      : id
        ? ['upstream-oauth-guidance', id]
        : ['upstream-oauth-guidance'],
    meta: { protected: true, ...workspaceConnectionMeta(scope) },
    retry: false,
    gcTime: 0,
    enabled: Boolean(id),
    queryFn: () => {
      return upstreamOAuthRequest(
        id,
        '/guidance',
        upstreamOAuthGuidanceStatusSchema,
        undefined,
        scope,
      )
    },
  })
}

export function bundledStatus(id: string, scope?: ConnectionWorkspace) {
  return queryOptions({
    queryKey: [...connectionQueryKey(scope), id, 'oauth'],
    meta: { protected: true, ...workspaceConnectionMeta(scope) },
    retry: false,
    queryFn: () => upstreamOAuthRequest(id, '', bundledOAuthStatusSchema, undefined, scope),
  })
}
