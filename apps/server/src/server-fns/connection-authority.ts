import { OperationError } from '@patchbay/utils'
import type { Register } from '@tanstack/react-router'
import { getRequest } from '@tanstack/react-start/server'
import { z } from 'zod'
import { assertCollaborativeMutation } from '../../runtime/collaborative-request'
import { type ConnectionWorkspace, connectionWorkspaceSchema } from '../lib/connection-workspace'

export function scopedInput<S extends z.ZodType>(input: S) {
  return z.strictObject({ scope: connectionWorkspaceSchema.optional(), input })
}

export function workspaceServices(context: Register['server']['requestContext']) {
  if (!context.workspaceServices) {
    throw new OperationError('UNAUTHORIZED', 'Sign in to Patchbay.')
  }

  return context.workspaceServices
}

export function workspaceConnectionAuthority(
  context: Register['server']['requestContext'],
  identity: NonNullable<Register['server']['requestContext']['workspaceServices']>['identity'],
  scope: ConnectionWorkspace | undefined,
  mutation = false,
): ReturnType<
  NonNullable<
    Register['server']['requestContext']['workspaceServices']
  >['identity']['connectionAuthority']
> {
  if (!scope) {
    throw new OperationError('WORKSPACE_UNAVAILABLE', 'Workspace not found.')
  }

  const { headers } = getRequest()
  if (mutation) {
    assertCollaborativeMutation(headers, context.origin)
  }

  return identity.connectionAuthority(scope.workspaceId, headers, scope.personalId)
}
