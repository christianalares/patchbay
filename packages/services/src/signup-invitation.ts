import { createHash } from 'node:crypto'
import { z } from 'zod'

export const signupInvitationIdentifier = 'patchbay-signup-invitation'

export function legacySignupInvitationId(email: string) {
  z.email().max(254).parse(email)
  if (email !== email.toLowerCase()) {
    return null
  }

  return createHash('sha256').update(`${signupInvitationIdentifier}\0${email}`).digest('hex')
}
