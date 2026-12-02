import {
  clientWorkspaceAccessSchema,
  oauthClientIdSchema,
  personalClientRevokeSchema,
  workspaceIdSchema,
} from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import type { Register } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { assertCollaborativeMutation } from '../../runtime/collaborative-request'
import type {} from '../request-context'
import { result } from './result'
export const registrations = createServerFn({ method: 'GET' }).handler(({ context }) => {
  return result(async () => {
    const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)

    return context.requireSqlite().installation.consumer.registrations(authority)
  })
})
export const removeRegistration = createServerFn({ method: 'POST' })
  .validator(oauthClientIdSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.requireSqlite().ownerAuth.assertBrowserMutation(getRequest().headers)
      const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)

      return context.requireSqlite().installation.consumer.removeRegistration(authority, data)
    })
  })

function userClients(context: Register['server']['requestContext']) {
  const { collaborativeAuth, installation } = context.requireSqlite()

  if (!collaborativeAuth || !installation.userClients) {
    throw new OperationError('UNAUTHORIZED', 'Sign in to a collaborative installation.')
  }

  return { clients: installation.userClients, identity: collaborativeAuth }
}

export const personalAuthorizations = createServerFn({ method: 'GET' })
  .validator(workspaceIdSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      if (context.workspaceServices) {
        const { identity, userClients } = context.workspaceServices
        const authority = await identity.clientAuthority(getRequest().headers)

        return userClients.authorizations(authority, data)
      }
      const { clients, identity } = userClients(context)
      const authority = await identity.clientAuthority(getRequest().headers)

      return clients.authorizations(authority, data)
    })
  })

export const setClientWorkspaceAccess = createServerFn({ method: 'POST' })
  .validator(clientWorkspaceAccessSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const { headers } = getRequest()
      assertCollaborativeMutation(headers, context.origin)
      if (context.workspaceServices) {
        const { identity, userClients } = context.workspaceServices
        const authority = await identity.clientAuthority(headers)

        return userClients.setWorkspaceAccess(authority, data)
      }
      const { clients, identity } = userClients(context)
      const authority = await identity.clientAuthority(headers)

      return clients.setWorkspaceAccess(authority, data)
    })
  })

export const revokePersonalAuthorization = createServerFn({ method: 'POST' })
  .validator(personalClientRevokeSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const { headers } = getRequest()
      assertCollaborativeMutation(headers, context.origin)
      if (context.workspaceServices) {
        const { identity, userClients } = context.workspaceServices
        const authority = await identity.clientAuthority(headers)

        return userClients.revokeAuthorization(authority, data)
      }
      const { clients, identity } = userClients(context)
      const authority = await identity.clientAuthority(headers)

      return clients.revokeAuthorization(authority, data)
    })
  })
