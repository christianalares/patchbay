import {
  clientGrantSavePath,
  type clientGrantSaveSchema,
  type clientGrantTargetSchema,
  type clientSkillAccessSchema,
  type clientWorkspaceAccessSchema,
  type clientWorkspaceLimitSchema,
  failureSchema,
  type personalClientRenameSchema,
  type personalClientRevokeSchema,
  type personalClientTargetSchema,
} from '@patchbay/contracts'
import { tryCatch } from '@patchbay/utils'
import { mutationOptions } from '@tanstack/react-query'
import { RequestResultError, unwrapRequestResult } from '../lib/request-result'
import { queryOptions } from '../queries'
import { serverFns } from '../server-fns'
export function revokePersonalAuthorization(personalId: string) {
  return mutationOptions({
    mutationFn: async (input: typeof personalClientRevokeSchema._input) => {
      const result = await serverFns.consumer.revokePersonalAuthorization({
        data: input,
        headers: { 'X-Patchbay-Request': '1' },
      })

      return unwrapRequestResult(result)
    },
    onSuccess: (_data, _input, _result, context) => {
      return context.client.invalidateQueries(
        queryOptions.consumer.personalAuthorizations(personalId),
      )
    },
  })
}

export function deletePersonalAuthorization() {
  return mutationOptions({
    mutationFn: async (input: typeof personalClientTargetSchema._input) => {
      const result = await serverFns.consumer.deletePersonalAuthorization({
        data: input,
        headers: { 'X-Patchbay-Request': '1' },
      })

      return unwrapRequestResult(result)
    },
    onSuccess: (_data, { personalId }, _result, context) => {
      return context.client.invalidateQueries(
        queryOptions.consumer.personalAuthorizations(personalId),
      )
    },
  })
}

export function setClientWorkspaceAccess() {
  return mutationOptions({
    mutationFn: async (input: typeof clientWorkspaceAccessSchema._input) => {
      const result = await serverFns.consumer.setClientWorkspaceAccess({
        data: input,
        headers: { 'X-Patchbay-Request': '1' },
      })

      return unwrapRequestResult(result)
    },
    onSuccess: (_data, { personalId }, _result, context) => {
      return context.client.invalidateQueries(
        queryOptions.consumer.personalAuthorizations(personalId),
      )
    },
  })
}

function clientGrantMutation<Input extends typeof clientGrantTargetSchema._input>(
  method: 'PATCH' | 'DELETE',
) {
  return mutationOptions({
    mutationFn: async (input: Input) => {
      const response = await fetch(clientGrantSavePath, {
        method,
        headers: { 'Content-Type': 'application/json', 'X-Patchbay-Request': '1' },
        body: JSON.stringify(input),
      })

      if (response.ok) {
        return
      }

      const [error, body] = await tryCatch((): Promise<unknown> => response.json())
      const failure = failureSchema.safeParse(body)

      if (error || !failure.success) {
        throw new Error(
          method === 'DELETE'
            ? 'Client grant could not be removed.'
            : 'Client grant could not be saved.',
        )
      }

      throw new RequestResultError(failure.data.error.code, failure.data.error.message)
    },
    onSuccess: async (_data, { personalId, authorizationId, connectionId }, _result, context) => {
      await Promise.all([
        context.client.invalidateQueries(queryOptions.consumer.personalAuthorizations(personalId)),
        context.client.invalidateQueries(
          queryOptions.consumer.clientGrantEditor({ personalId, authorizationId }),
        ),
        context.client.invalidateQueries(
          queryOptions.consumer.clientGrantEditor({ personalId, connectionId }),
        ),
      ])
    },
  })
}

export function saveClientGrant() {
  return clientGrantMutation<typeof clientGrantSaveSchema._input>('PATCH')
}

export function removeClientGrant() {
  return clientGrantMutation<typeof clientGrantTargetSchema._input>('DELETE')
}

export function setClientWorkspaceLimit() {
  return mutationOptions({
    mutationFn: async (input: typeof clientWorkspaceLimitSchema._input) => {
      const result = await serverFns.consumer.setClientWorkspaceLimit({
        data: input,
        headers: { 'X-Patchbay-Request': '1' },
      })

      return unwrapRequestResult(result)
    },
    onSuccess: async (_data, { personalId }, _result, context) => {
      await Promise.all([
        context.client.invalidateQueries(queryOptions.consumer.personalAuthorizations(personalId)),
        context.client.invalidateQueries({ queryKey: ['consumer', personalId, 'client-grants'] }),
      ])
    },
  })
}

export function renamePersonalAuthorization() {
  return mutationOptions({
    mutationFn: async (input: typeof personalClientRenameSchema._input) => {
      const result = await serverFns.consumer.renamePersonalAuthorization({
        data: input,
        headers: { 'X-Patchbay-Request': '1' },
      })

      return unwrapRequestResult(result)
    },
    onSuccess: async (_data, { personalId, authorizationId }, _result, context) => {
      await Promise.all([
        context.client.invalidateQueries(queryOptions.consumer.personalAuthorizations(personalId)),
        context.client.invalidateQueries(
          queryOptions.consumer.clientGrantEditor({ personalId, authorizationId }),
        ),
      ])
    },
  })
}
export function setClientSkillAccess() {
  return mutationOptions({
    mutationFn: async (input: typeof clientSkillAccessSchema._input) => {
      const result = await serverFns.consumer.setClientSkillAccess({
        data: input,
        headers: { 'X-Patchbay-Request': '1' },
      })

      return unwrapRequestResult(result)
    },
    onSuccess: (_data, { personalId, authorizationId }, _result, context) => {
      return context.client.invalidateQueries(
        queryOptions.consumer.clientGrantEditor({ personalId, authorizationId }),
      )
    },
  })
}
