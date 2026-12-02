import { accountInvitationSchema, operatorProofPurposeSchema } from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { assertCollaborativeMutation } from '../../runtime/collaborative-request'
import type {} from '../request-context'
import { result } from './result'

export const workspace = createServerFn({ method: 'GET' }).handler(({ context }) => {
  return result(async () => {
    const { headers } = getRequest()

    return context.identity?.currentWorkspace(headers) ?? null
  })
})

export const operatorConfirmation = createServerFn({ method: 'GET' })
  .validator(operatorProofPurposeSchema)
  .handler(({ context, data: purpose }) => {
    return result(async () => {
      const { headers } = getRequest()

      return context.identity?.readConfirmation(purpose, headers) ?? null
    })
  })

export const inviteAccount = createServerFn({ method: 'POST' })
  .validator(accountInvitationSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const { headers } = getRequest()
      assertCollaborativeMutation(headers, context.origin)

      if (!context.identity) {
        throw new OperationError('UNAUTHORIZED', 'Sign in with GitHub to continue.')
      }

      return context.identity.issueAccountInvitation(data, headers)
    })
  })
