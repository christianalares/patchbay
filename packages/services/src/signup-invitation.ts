import { createHash } from 'node:crypto'
import { accountInvitationSchema } from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'

export const signupInvitationIdentifier = 'patchbay-signup-invitation'
const recipientEmail = accountInvitationSchema.shape.email

// One pending invitation per address. Reissuing it renews the expiry.
export function signupInvitationRecord(input: unknown) {
  const email = recipientEmail.safeParse(input)
  if (!email.success) {
    throw new OperationError('INPUT_INVALID', 'Enter the recipient’s primary GitHub email address.')
  }

  const now = new Date()
  const id = createHash('sha256')
    .update(`${signupInvitationIdentifier}\0${email.data}`)
    .digest('hex')

  return {
    id,
    identifier: signupInvitationIdentifier,
    value: email.data,
    createdAt: now,
    updatedAt: now,
    expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
  }
}
