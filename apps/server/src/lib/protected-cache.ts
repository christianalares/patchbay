import type { QueryClient } from '@tanstack/react-query'

import { alerts, modals, sheets } from '../overlays'
import { queryOptions } from '../queries'
import { connectionQueryKey } from './connection-workspace'

export function clearProtectedQueries(queryClient: QueryClient) {
  modals.popAllModals()
  alerts.popAllModals()
  sheets.popAllModals()
  queryClient.removeQueries({
    predicate: (query) => query.meta?.protected === true,
  })
}

export function clearDeniedWorkspaceQueries(
  queryClient: QueryClient,
  personalId: string,
  workspaceId: string,
) {
  queryClient.removeQueries({
    queryKey: connectionQueryKey({ personalId, workspaceId }),
  })
  queryClient.removeQueries(queryOptions.activity.recent({ personalId, workspaceId }))
  queryClient.removeQueries(queryOptions.bots.list({ personalId, workspaceId }))
  queryClient.removeQueries(queryOptions.workspaces.inspect(personalId, workspaceId))
  queryClient.removeQueries(queryOptions.workspaces.members(personalId, workspaceId))
  queryClient.removeQueries(
    queryOptions.invitations.list({ kind: 'workspace', personalId, workspaceId }),
  )
  void queryClient.resetQueries(queryOptions.workspaces.list(personalId))
}
