import type { invitationManagementScopeSchema } from '@patchbay/contracts'
import { queryOptions } from '@tanstack/react-query'
import { workspaceConnectionMeta } from '../lib/connection-workspace'
import { unwrapRequestResult } from '../lib/request-result'
import { serverFns } from '../server-fns'

export function inspect(invitationId: string) {
  return queryOptions({
    queryKey: ['invitations', invitationId] as const,
    meta: { protected: true },
    retry: false,
    queryFn: async ({ signal }) => {
      const result = await serverFns.invitations.inspect({
        data: { invitationId },
        signal,
      })

      return unwrapRequestResult(result)
    },
  })
}

export function list(scope: typeof invitationManagementScopeSchema._output) {
  const { kind: _kind, ...workspace } = scope

  return queryOptions({
    queryKey: ['invitations', 'list', scope] as const,
    meta: {
      protected: true,
      ...workspaceConnectionMeta('workspaceId' in workspace ? workspace : undefined),
    },
    retry: false,
    queryFn: async ({ signal }) => {
      const result = await serverFns.invitations.list({ data: scope, signal })

      return unwrapRequestResult(result)
    },
  })
}
