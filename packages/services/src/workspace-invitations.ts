import { randomUUID } from 'node:crypto'
import {
  assignableInvitationRoles,
  invitationManagementActionSchema,
  invitationManagementScopeSchema,
  workspaceInvitationAcceptSchema,
  workspaceInvitationCreateSchema,
  workspaceInvitationGrantsSchema,
  workspaceInvitationIdSchema,
} from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import { canManageInvitation, invitationLifetime, invitationStatus } from './invitation-status.js'
import type { InvitationMatch, InvitationStore } from './postgres-invitation-store.js'

const consentLifetime = 10 * 60 * 1000

type SignedInUser = {
  session: { id: string }
  user: { id: string; name: string }
}
type ReadSession = () => Promise<SignedInUser | null>

export function createWorkspaceInvitations(
  store: InvitationStore,
  persistence: {
    serialize<T>(read: () => T | Promise<T>): Promise<T>
    transaction<T>(write: () => Promise<T>): Promise<T>
  },
) {
  async function currentGrants(
    workspaceId: string,
    grants: typeof workspaceInvitationGrantsSchema._output,
  ) {
    const policies = []
    for (const grant of grants) {
      const selections = await store.selection(workspaceId, grant)

      if (!selections) {
        return null
      }

      policies.push({
        connectionId: grant.connectionId,
        mode: grant.mode,
        selections,
      })
    }

    return policies
  }

  async function eligibleInvitation(id: string) {
    const pending = await store.pending(id)
    if (!pending) {
      return null
    }
    const role = assignableInvitationRoles(pending.inviterRole).find(
      (role) => role === pending.invitation.role,
    )

    if (!role) {
      return null
    }

    const grants = workspaceInvitationGrantsSchema.safeParse(pending.invitation.initialGrants)
    const policies = grants.success ? await currentGrants(pending.workspaceId, grants.data) : null

    return policies ? { ...pending, role, policies } : null
  }

  function matchesPending(
    match: InvitationMatch,
    pending: NonNullable<Awaited<ReturnType<typeof eligibleInvitation>>>,
  ) {
    return (
      pending.invitation.id === match.invitationId &&
      pending.workspaceId === match.workspaceId &&
      (!pending.invitation.email || pending.invitation.email === match.email) &&
      pending.role === match.role &&
      match.expiresAt.getTime() > Date.now()
    )
  }

  async function isCurrentMatch(match: InvitationMatch) {
    const pending = await eligibleInvitation(match.invitationId)

    return pending !== null && matchesPending(match, pending)
  }

  async function createMembership(
    userId: string,
    pending: NonNullable<Awaited<ReturnType<typeof eligibleInvitation>>>,
  ) {
    const organizationId = pending.invitation.organizationId
    const existing = await store.existingMember(organizationId, userId)
    if (existing) {
      throw new OperationError(
        'INVITATION_ALREADY_MEMBER',
        'You are already a member of this Shared Workspace.',
      )
    }
    const memberId = randomUUID()
    await store.insertMember({
      id: memberId,
      organizationId,
      userId,
      role: pending.role,
      createdAt: new Date(),
    })
    for (const policy of pending.policies) {
      await store.insertGrant({ ...policy, memberId, revision: randomUUID() })
    }
    await store.markAccepted(pending.invitation.id)
    return { workspaceId: pending.workspaceId }
  }

  async function requireInviter(
    scope: { personalId: string; workspaceId: string },
    readSession: ReadSession,
  ) {
    const proof = await readSession()
    if (!proof) {
      throw new OperationError('UNAUTHORIZED', 'Sign in with GitHub to continue.')
    }

    if ((await store.personalId(proof.user.id)) !== scope.personalId) {
      throw new OperationError(
        'WORKSPACE_SESSION_CHANGED',
        'Your GitHub session changed. Reopen the invitation form.',
      )
    }

    const actor = await store.actor(scope.workspaceId, proof.user.id)
    if (!actor) {
      throw new OperationError('WORKSPACE_UNAVAILABLE', 'Shared Workspace not found.')
    }

    return { ...actor, userId: proof.user.id }
  }

  async function workspaceInvitationStatus(
    invitation: { id: string; status: string; expiresAt: Date },
    now: Date,
  ) {
    const status = invitationStatus(
      invitation.expiresAt,
      {
        used: invitation.status === 'accepted',
        revoked: invitation.status === 'canceled',
      },
      now,
    )
    if (status === 'active' && !(await eligibleInvitation(invitation.id))) {
      return 'unavailable' as const
    }

    return status
  }

  return {
    async issue(input: unknown, readSession: ReadSession) {
      const parsed = workspaceInvitationCreateSchema.safeParse(input)

      if (!parsed.success) {
        throw new OperationError(
          'INPUT_INVALID',
          'Check the recipient email, Workspace role, and initial grants.',
        )
      }

      const { workspaceId, personalId, email, role, grants } = parsed.data

      return persistence.transaction(async () => {
        const actor = await requireInviter({ workspaceId, personalId }, readSession)

        if (!assignableInvitationRoles(actor.role).includes(role)) {
          throw new OperationError('FORBIDDEN', 'You cannot invite someone to this Workspace role.')
        }

        if (!(await currentGrants(workspaceId, grants))) {
          throw new OperationError(
            'TOOL_POLICY_CHANGED',
            'A Connection or tool selection changed. Review the initial grants before trying again.',
          )
        }

        const id = randomUUID()
        const createdAt = new Date()
        await store.insertInvitation({
          id,
          organizationId: actor.organizationId,
          email,
          role,
          status: 'pending',
          createdAt,
          expiresAt: new Date(createdAt.getTime() + invitationLifetime),
          inviterId: actor.userId,
          initialGrants: grants,
        })

        return { invitationId: id }
      })
    },
    list(input: unknown, readSession: ReadSession) {
      const scope = invitationManagementScopeSchema.parse(input)
      if (scope.kind !== 'workspace') {
        throw invitationUnavailable()
      }

      return persistence.transaction(async () => {
        const actor = await requireInviter(scope, readSession)
        if (!assignableInvitationRoles(actor.role).length) {
          throw new OperationError('FORBIDDEN', 'You cannot manage invitations for this Workspace.')
        }
        const invitations = await store.listWorkspace(
          actor.organizationId,
          actor.role === 'owner' ? undefined : actor.userId,
        )
        const now = new Date()

        const history = []
        for (const invitation of invitations) {
          const status = await workspaceInvitationStatus(invitation, now)
          history.push({
            id: invitation.id,
            email: invitation.email,
            role:
              assignableInvitationRoles('owner').find((role) => role === invitation.role) ?? null,
            status,
            createdAt: invitation.createdAt.toISOString(),
            expiresAt: invitation.expiresAt.toISOString(),
            usedAt: invitation.usedAt?.toISOString() ?? null,
          })
        }

        return history
      })
    },
    manage(input: unknown, readSession: ReadSession) {
      const { scope, invitationId, action } = invitationManagementActionSchema.parse(input)
      if (scope.kind !== 'workspace') {
        throw invitationUnavailable()
      }

      return persistence.transaction(async () => {
        const actor = await requireInviter(scope, readSession)
        if (!assignableInvitationRoles(actor.role).length) {
          throw new OperationError('FORBIDDEN', 'You cannot manage invitations for this Workspace.')
        }
        const [invitation] = await store.listWorkspace(
          actor.organizationId,
          actor.role === 'owner' ? undefined : actor.userId,
          invitationId,
        )
        if (
          !invitation ||
          !canManageInvitation(await workspaceInvitationStatus(invitation, new Date()), action)
        ) {
          throw invitationUnavailable()
        }

        if (action === 'revoke') {
          await store.revokeWorkspace(invitationId)
        } else {
          await store.deleteWorkspace(invitationId)
        }

        return { updated: true }
      })
    },
    async inspect(input: unknown, readSession: ReadSession) {
      const parsed = workspaceInvitationIdSchema.safeParse(input)

      if (!parsed.success) {
        return null
      }

      const { invitationId } = parsed.data
      const proof = await readSession()

      return persistence.serialize(async () => {
        const pending = await eligibleInvitation(invitationId)

        if (!pending) {
          return null
        }

        const consent =
          proof && (await store.consent(invitationId, proof.session.id, proof.user.id))

        return {
          emailRestricted: !!pending.invitation.email,
          recipient:
            proof && consent && matchesPending(consent, pending)
              ? {
                  workspaceName: pending.workspaceName,
                  role: pending.role,
                  consentId: consent.id,
                  githubLogin: proof.user.name,
                  email: consent.email,
                }
              : null,
        }
      })
    },
    async begin(input: unknown) {
      const parsed = workspaceInvitationIdSchema.safeParse(input)

      if (!parsed.success) {
        throw invitationUnavailable()
      }

      const { invitationId } = parsed.data
      const pending = await persistence.serialize(() => eligibleInvitation(invitationId))

      if (!pending) {
        throw invitationUnavailable()
      }

      return { invitationId, workspaceId: pending.workspaceId }
    },
    match(
      id: string,
      identity: { id: string; verifiedEmails: string[]; verifiedPrimary?: string | undefined },
    ) {
      return persistence.serialize(async () => {
        const pending = await eligibleInvitation(id)

        if (!pending) {
          return null
        }
        const email =
          pending.invitation.email || identity.verifiedPrimary || identity.verifiedEmails[0]

        if (!email || !identity.verifiedEmails.includes(email)) {
          return null
        }

        return {
          invitationId: id,
          workspaceId: pending.workspaceId,
          githubAccountId: identity.id,
          email,
          role: pending.role,
          expiresAt: new Date(
            Math.min(pending.invitation.expiresAt.getTime(), Date.now() + consentLifetime),
          ),
        }
      })
    },
    async joinOnSignup(userId: string, match: InvitationMatch) {
      const pending = await eligibleInvitation(match.invitationId)
      if (!pending || !matchesPending(match, pending)) {
        throw invitationUnavailable()
      }
      return createMembership(userId, pending)
    },
    // Better Auth calls this during the adapter transaction that creates the User.
    allowsRegistration(match: InvitationMatch) {
      return isCurrentMatch(match)
    },
    recordConsent(sessionId: string, match: InvitationMatch) {
      return persistence.serialize(async () => {
        if (!(await isCurrentMatch(match))) {
          return
        }

        await store.saveConsent({ ...match, id: randomUUID(), sessionId })
      })
    },
    async accept(input: unknown, readSession: ReadSession) {
      const parsed = workspaceInvitationAcceptSchema.safeParse(input)

      if (!parsed.success) {
        throw consentRequired()
      }

      const { invitationId, consentId } = parsed.data

      return persistence.transaction(async () => {
        const proof = await readSession()
        const pending = await eligibleInvitation(invitationId)

        if (!pending) {
          throw invitationUnavailable()
        }

        if (!proof) {
          throw consentRequired()
        }

        const consent = await store.consent(invitationId, proof.session.id, proof.user.id)

        if (consent?.id !== consentId || !matchesPending(consent, pending)) {
          throw consentRequired()
        }

        const result = await createMembership(proof.user.id, pending)
        await store.clearConsent(proof.session.id)
        return result
      })
    },
  }
}

export function invitationUnavailable() {
  return new OperationError(
    'INVITATION_UNAVAILABLE',
    'This invitation is no longer available. Ask for a new invitation.',
  )
}

function consentRequired() {
  return new OperationError(
    'INVITATION_CONSENT_REQUIRED',
    'Confirm your GitHub account for this invitation again.',
  )
}

export function bindWorkspaceInvitations(
  invitations: ReturnType<typeof createWorkspaceInvitations>,
  browserSession: (headers: Headers) => ReturnType<ReadSession>,
) {
  return {
    issue(input: unknown, headers: Headers) {
      return invitations.issue(input, () => browserSession(headers))
    },
    accept(input: unknown, headers: Headers) {
      return invitations.accept(input, () => browserSession(headers))
    },
    list(input: unknown, headers: Headers) {
      return invitations.list(input, () => browserSession(headers))
    },
    manage(input: unknown, headers: Headers) {
      return invitations.manage(input, () => browserSession(headers))
    },
  }
}
