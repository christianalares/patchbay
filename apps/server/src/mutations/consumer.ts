import {
  type clientWorkspaceAccessSchema,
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
import { unwrapRequestResult } from '../lib/request-result'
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

export function renamePersonalAuthorization() {
  return mutationOptions({
    mutationFn: async (input: typeof personalClientRenameSchema._input) => {
      const result = await serverFns.consumer.renamePersonalAuthorization({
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
