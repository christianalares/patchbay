import { workspaceIdSchema } from '@patchbay/contracts'
import { z } from 'zod'
import { RequestResultError } from './request-result'

export const connectionWorkspaceSchema = z.strictObject({
  workspaceId: workspaceIdSchema.shape.id,
  personalId: workspaceIdSchema.shape.id,
})

export type ConnectionWorkspace = z.infer<typeof connectionWorkspaceSchema>

export function connectionQueryKey(scope?: ConnectionWorkspace) {
  return scope
    ? (['workspaces', scope.personalId, 'connections', scope.workspaceId] as const)
    : (['connections'] as const)
}

export function workspaceAccessDenied(error: unknown) {
  return (
    error instanceof RequestResultError &&
    ['UNAUTHORIZED', 'FORBIDDEN', 'WORKSPACE_UNAVAILABLE', 'WORKSPACE_SESSION_CHANGED'].includes(
      error.code,
    )
  )
}

export function accessibleWorkspaceData<T>(
  result: { data?: T | undefined; error: unknown } | undefined,
) {
  return result && !workspaceAccessDenied(result.error) ? result.data : undefined
}

export function connectionAccessDenied(error: unknown) {
  return (
    workspaceAccessDenied(error) ||
    (error instanceof RequestResultError && error.code === 'CONNECTION_UNAVAILABLE')
  )
}

export function workspaceConnectionMeta(scope?: ConnectionWorkspace) {
  return scope ? { workspaceConnection: scope } : {}
}
