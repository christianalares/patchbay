import { randomUUID } from 'node:crypto'
import { canManageInvitation, invitationLifetime, invitationStatus } from './invitation-status.js'
import type { InvitationStore } from './postgres-invitation-store.js'

export function createAccountInvitations(
  store: Pick<
    InvitationStore,
    'insert' | 'accountById' | 'listAccounts' | 'redeemAccount' | 'revokeAccount' | 'deleteAccount'
  >,
) {
  type AccountInvitation = NonNullable<Awaited<ReturnType<typeof store.accountById>>>

  function status(invitation: AccountInvitation, now = new Date()) {
    return invitationStatus(
      invitation.expiresAt,
      { used: !!invitation.usedAt, revoked: !!invitation.revokedAt },
      now,
    )
  }

  return {
    async issue(email: string) {
      const id = randomUUID()
      const createdAt = new Date()
      const expiresAt = new Date(createdAt.getTime() + invitationLifetime)
      await store.insert({ id, email, createdAt, expiresAt })

      return { invitationId: id, email, expiresAt: expiresAt.toISOString() }
    },
    async active(id: string) {
      const invitation = await store.accountById(id)

      return invitation && status(invitation) === 'active' ? invitation : null
    },
    async list() {
      const invitations = await store.listAccounts()
      const now = new Date()

      return invitations.map((invitation) => {
        return {
          id: invitation.id,
          email: invitation.email,
          role: null,
          status: status(invitation, now),
          createdAt: invitation.createdAt.toISOString(),
          expiresAt: invitation.expiresAt.toISOString(),
          usedAt: invitation.usedAt?.toISOString() ?? null,
        }
      })
    },
    async manage(invitationId: string, action: 'revoke' | 'delete') {
      const invitation = await store.accountById(invitationId)
      const now = new Date()
      if (!invitation || !canManageInvitation(status(invitation, now), action)) {
        return false
      }

      if (action === 'revoke') {
        await store.revokeAccount(invitationId, now)
      } else {
        await store.deleteAccount(invitationId)
      }

      return true
    },
    redeem(id: string) {
      return store.redeemAccount(id, new Date())
    },
  }
}
