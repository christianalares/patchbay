import type {
  workspaceCreateSchema,
  workspaceMemberRemovalSchema,
  workspaceMemberRoleEditSchema,
  workspaceRenameSchema,
  workspaceShortcutPrefixEditSchema,
} from '@patchbay/contracts'
import { mutationOptions } from '@tanstack/react-query'
import type { z } from 'zod'
import { type ConnectionWorkspace, workspaceConnectionMeta } from '../lib/connection-workspace'
import { clearDeniedWorkspaceQueries } from '../lib/protected-cache'
import { RequestResultError, unwrapRequestResult } from '../lib/request-result'
import { queryOptions } from '../queries'
import { serverFns } from '../server-fns'

const headers = { 'X-Patchbay-Request': '1' }

export function editMemberRole(scope: ConnectionWorkspace) {
  return mutationOptions({
    meta: workspaceConnectionMeta(scope),
    mutationFn: async (input: Omit<typeof workspaceMemberRoleEditSchema._input, 'id'>) => {
      const result = await serverFns.workspaces.editMemberRole({
        data: { ...input, id: scope.workspaceId, personalId: scope.personalId },
        headers,
      })

      return unwrapRequestResult(result)
    },
    onSettled: async (_data, _error, _input, _result, { client }) => {
      await Promise.all([
        client.invalidateQueries(
          queryOptions.workspaces.members(scope.personalId, scope.workspaceId),
        ),
        client.invalidateQueries(queryOptions.invitations.list({ kind: 'workspace', ...scope })),
      ])
    },
  })
}

export function create(personalId: string) {
  return mutationOptions({
    mutationFn: async (input: z.input<typeof workspaceCreateSchema>) => {
      const result = await serverFns.workspaces.create({
        data: input,
        headers,
      })

      return unwrapRequestResult(result)
    },
    onSuccess: (_data, _input, _result, context) => {
      return context.client.invalidateQueries(queryOptions.workspaces.list(personalId))
    },
  })
}

export function rename(personalId: string) {
  return mutationOptions({
    mutationFn: async (input: z.input<typeof workspaceRenameSchema>) => {
      const result = await serverFns.workspaces.rename({
        data: input,
        headers,
      })

      return unwrapRequestResult(result)
    },
    onSuccess: (_workspace, _input, _result, context) => {
      return context.client.invalidateQueries(queryOptions.workspaces.list(personalId))
    },
    onError: (error, input, _result, context) => {
      if (error instanceof RequestResultError && error.code === 'WORKSPACE_UNAVAILABLE') {
        clearDeniedWorkspaceQueries(context.client, personalId, input.id)
      }
    },
  })
}

export function editShortcutPrefix(personalId: string) {
  return mutationOptions({
    mutationFn: async (input: z.input<typeof workspaceShortcutPrefixEditSchema>) => {
      const result = await serverFns.workspaces.editShortcutPrefix({
        data: input,
        headers,
      })

      return unwrapRequestResult(result)
    },
    onSuccess: (_workspace, input, _result, context) => {
      return Promise.all([
        context.client.invalidateQueries(queryOptions.workspaces.list(personalId)),
        context.client.invalidateQueries(queryOptions.workspaces.inspect(personalId, input.id)),
      ])
    },
    onError: (error, input, _result, context) => {
      if (error instanceof RequestResultError && error.code === 'WORKSPACE_UNAVAILABLE') {
        clearDeniedWorkspaceQueries(context.client, personalId, input.id)
      }
    },
  })
}

export function removeMember(scope: ConnectionWorkspace) {
  return mutationOptions({
    meta: workspaceConnectionMeta(scope),
    mutationFn: async (input: Pick<typeof workspaceMemberRemovalSchema._input, 'memberId'>) => {
      const result = await serverFns.workspaces.removeMember({
        data: { ...input, id: scope.workspaceId, personalId: scope.personalId },
        headers,
      })

      return unwrapRequestResult(result)
    },
    onSuccess: (_member, _input, _result, context) => {
      return Promise.all([
        context.client.invalidateQueries(
          queryOptions.workspaces.members(scope.personalId, scope.workspaceId),
        ),
        context.client.invalidateQueries(queryOptions.connections.list(scope)),
      ])
    },
  })
}
