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
import { queryOptions } from '../queries'

export function setup(purpose: OperatorProofPurpose) {
  return mutationOptions({
    mutationFn: async (input: z.input<typeof operatorSetupSchema>) => {
      const body = await postIdentity(purpose, input)

      return githubAuthorizationSchema.parse(body)
    },
  })
}

export function inviteAccount() {
  return mutationOptions({
    mutationFn: async (input: z.input<typeof accountInvitationSchema>) => {
      const body = await postIdentity('account-invitations', input)
      return z.object({ email: z.email(), expiresAt: z.iso.datetime() }).parse(body)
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
