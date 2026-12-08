import type { workspaceCreateSchema, workspaceMemberRemovalSchema } from '@patchbay/contracts'
import { mutationOptions } from '@tanstack/react-query'
import type { z } from 'zod'
import { type ConnectionWorkspace, workspaceConnectionMeta } from '../lib/connection-workspace'
import { unwrapRequestResult } from '../lib/request-result'
import { queryOptions } from '../queries'
import { serverFns } from '../server-fns'

const headers = { 'X-Patchbay-Request': '1' }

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
