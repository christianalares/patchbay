import {
  type accountInvitationSchema,
  githubAuthorizationSchema,
  type OperatorProofPurpose,
  type operatorConfirmationInputSchema,
  type operatorSetupSchema,
} from '@patchbay/contracts'
import { mutationOptions } from '@tanstack/react-query'
import { z } from 'zod'
import { postIdentity } from '../lib/identity-request'
import { clearProtectedQueries } from '../lib/protected-cache'
import { unwrapRequestResult } from '../lib/request-result'
import { queryOptions } from '../queries'
import { serverFns } from '../server-fns'

export function setup(purpose: OperatorProofPurpose) {
  return mutationOptions({
    mutationFn: async (input: z.input<typeof operatorSetupSchema>) => {
      const body = await postIdentity(purpose, input)

      return githubAuthorizationSchema.parse(body)
    },
  })
}

export function inviteAccount(personalId: string) {
  return mutationOptions({
    mutationFn: async (input: z.input<typeof accountInvitationSchema>) => {
      const response = await serverFns.identity.inviteAccount({
        data: { ...input, personalId },
        headers: { 'X-Patchbay-Request': '1' },
      })
      return unwrapRequestResult(response)
    },
    onSuccess(_result, _input, _mutation, { client }) {
      return client.invalidateQueries(
        queryOptions.invitations.list({ kind: 'account', personalId }),
      )
    },
  })
}

export function login() {
  return mutationOptions({
    mutationFn: async () => {
      const body = await postIdentity('login')

      return githubAuthorizationSchema.parse(body)
    },
  })
}

const completed = z.object({ success: z.literal(true) })
export function confirmOperator(purpose: OperatorProofPurpose) {
  return mutationOptions({
    mutationFn: async (input: z.input<typeof operatorConfirmationInputSchema>) => {
      const body = await postIdentity(
        purpose === 'setup' ? 'confirm-operator' : 'confirm-recovery',
        input,
      )

      return completed.parse(body)
    },
    onSuccess: (_data, _input, _result, context) => {
      context.client.removeQueries(queryOptions.identity.operatorConfirmation(purpose))
    },
  })
}

export function logout() {
  return mutationOptions({
    mutationFn: async () => {
      const body = await postIdentity('logout')

      return completed.parse(body)
    },
    onSuccess: (_data, _input, _result, context) => {
      clearProtectedQueries(context.client)
    },
  })
}
