import {
  invitationManagementActionSchema,
  invitationManagementScopeSchema,
  invitationPath,
  workspaceInvitationAcceptSchema,
  workspaceInvitationCreateSchema,
  workspaceInvitationIdSchema,
} from '@patchbay/contracts'
import type { CollaborativeAuthentication } from '@patchbay/services'
import { OperationError } from '@patchbay/utils'
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { assertCollaborativeMutation } from '../../runtime/collaborative-request'
import { result } from './result'

function requireInvitations(auth: Pick<CollaborativeAuthentication, 'invitations'> | null) {
  if (!auth) {
    throw new OperationError('INVITATION_UNAVAILABLE', 'This invitation is unavailable.')
  }

  return auth.invitations
}

export const inspect = createServerFn({ method: 'GET' })
  .validator(workspaceInvitationIdSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      return context.identity?.inspectInvitation(data, getRequest().headers) ?? null
    })
  })

export const issue = createServerFn({ method: 'POST' })
  .validator(workspaceInvitationCreateSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const { headers } = getRequest()
      assertCollaborativeMutation(headers, context.origin)
      const invitations = requireInvitations(context.identity)
      const { invitationId } = await invitations.issue(data, headers)

      return {
        invitationId,
        url: new URL(invitationPath(invitationId), context.origin).href,
      }
    })
  })

export const accept = createServerFn({ method: 'POST' })
  .validator(workspaceInvitationAcceptSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const { headers } = getRequest()
      assertCollaborativeMutation(headers, context.origin)
      const invitations = requireInvitations(context.identity)

      return invitations.accept(data, headers)
    })
  })

export const list = createServerFn({ method: 'GET' })
  .validator(invitationManagementScopeSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      if (!context.identity) {
        throw new OperationError('UNAUTHORIZED', 'Sign in with GitHub to continue.')
      }

      const { headers } = getRequest()
      const invitations =
        data.kind === 'account'
          ? await context.identity.listAccountInvitations(data, headers)
          : await context.identity.invitations.list(data, headers)

      return invitations.map((invite) => {
        return {
          ...invite,
          url:
            invite.status === 'active'
              ? new URL(invitationPath(invite.id), context.origin).href
              : null,
        }
      })
    })
  })

export const manage = createServerFn({ method: 'POST' })
  .validator(invitationManagementActionSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const { headers } = getRequest()
      assertCollaborativeMutation(headers, context.origin)

      if (!context.identity) {
        throw new OperationError('UNAUTHORIZED', 'Sign in with GitHub to continue.')
      }

      return data.scope.kind === 'account'
        ? context.identity.manageAccountInvitation(data, headers)
        : context.identity.invitations.manage(data, headers)
    })
  })
