import { failureSchema, type OperatorProofPurpose } from '@patchbay/contracts'
import { tryCatch } from '@patchbay/utils'
import { RequestResultError } from './request-result'

export async function postIdentity(
  operation:
    | OperatorProofPurpose
    | 'login'
    | 'confirm-operator'
    | 'confirm-recovery'
    | 'logout'
    | 'invitation'
    | 'account-invitations',
  input: unknown = {},
) {
  const response = await fetch(`/api/identity/${operation}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Patchbay-Request': '1' },
    body: JSON.stringify(input),
  })

  if (!response.ok) {
    const [parseError, body] = await tryCatch((): Promise<unknown> => response.json())
    if (!parseError) {
      const failure = failureSchema.safeParse(body)

      if (failure.success) {
        const { code, message } = failure.data.error

        throw new RequestResultError(code, message)
      }
    }

    throw new Error(
      response.status === 413
        ? 'The request is too large. Check the information entered and try again.'
        : 'The request could not be completed. Check your connection and try again.',
    )
  }

  const body: unknown = await response.json()

  return body
}
