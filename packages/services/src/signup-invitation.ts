import { createHash } from 'node:crypto'
import { OperationError } from '@patchbay/utils'
import { z } from 'zod'

export const signupInvitationIdentifier = 'patchbay-signup-invitation'
const recipientEmail = z.string().trim().toLowerCase().pipe(z.email().max(254))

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
