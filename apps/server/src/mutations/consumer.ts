import {
  clientGrantSavePath,
  type clientGrantSaveSchema,
  type clientWorkspaceAccessSchema,
  failureSchema,
  type oauthClientIdSchema,
  oauthClientReceiptSchema,
  type oauthClientRegistrationSchema,
  type personalClientRenameSchema,
  type personalClientRevokeSchema,
  type personalClientTargetSchema,
} from '@patchbay/contracts'
import { tryCatch } from '@patchbay/utils'
import { mutationOptions } from '@tanstack/react-query'
import { unwrapOwnerResult } from '../lib/owner-client'
import { RequestResultError, unwrapRequestResult } from '../lib/request-result'
import { queryOptions } from '../queries'
import { serverFns } from '../server-fns'
export function register() {
  return mutationOptions({
    gcTime: 0,
    mutationFn: async (input: typeof oauthClientRegistrationSchema._input) => {
      const [error, response] = await tryCatch(() => {
        return fetch('/api/management/v1/oauth-clients', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Patchbay-Request': '1',
          },
          body: JSON.stringify(input),
        })
      })

      if (error) {
        throw new Error(
          'Registration could not be confirmed. Refresh the client list before retrying.',
        )
      }

      if (!response.ok) {
        throw new Error(
          'Registration was rejected. Check the callback, application type and current Owner session, then try again.',
        )
      }

      const result: unknown = await response.json()

      return oauthClientReceiptSchema.parse(result)
    },
    onSuccess: async (_data, _input, _result, context) => {
      await context.client.invalidateQueries(queryOptions.consumer.registrations())
    },
  })
}
export function removeRegistration() {
  return mutationOptions({
    gcTime: 0,
    mutationFn: async (input: typeof oauthClientIdSchema._input) => {
      const result = await serverFns.consumer.removeRegistration({
        data: input,
        headers: { 'X-Patchbay-Request': '1' },
      })

      return unwrapOwnerResult(result)
    },
    onSuccess: async (_data, _input, _result, context) => {
      await context.client.invalidateQueries(queryOptions.consumer.registrations())
    },
  })
}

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

export function saveClientGrant() {
  return mutationOptions({
    mutationFn: async (input: typeof clientGrantSaveSchema._input) => {
      const response = await fetch(clientGrantSavePath, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-Patchbay-Request': '1' },
        body: JSON.stringify(input),
      })

      if (response.ok) {
        return
      }

      const [error, body] = await tryCatch((): Promise<unknown> => response.json())
      const failure = failureSchema.safeParse(body)

      if (error || !failure.success) {
        throw new Error('Client grant could not be saved.')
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
