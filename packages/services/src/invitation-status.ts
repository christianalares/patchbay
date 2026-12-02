import type { InvitationStatus } from '@patchbay/contracts'

export const invitationLifetime = 7 * 24 * 60 * 60 * 1000

export function invitationStatus(
  expiresAt: Date,
  flags: { used: boolean; revoked: boolean },
  now: Date,
): InvitationStatus {
  if (flags.used) {
    return 'used'
  }
  if (flags.revoked) {
    return 'revoked'
  }
  return expiresAt <= now ? 'expired' : 'active'
}

export function canManageInvitation(status: InvitationStatus, action: 'revoke' | 'delete') {
  return action === 'revoke' ? status === 'active' : status !== 'active'
}
