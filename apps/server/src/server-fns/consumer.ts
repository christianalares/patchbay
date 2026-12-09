import {
  clientGrantEditorSchema,
  clientSkillAccessSchema,
  clientWorkspaceAccessSchema,
  clientWorkspaceLimitSchema,
  personalClientRenameSchema,
  personalClientRevokeSchema,
  personalClientTargetSchema,
  workspaceIdSchema,
} from '@patchbay/contracts'
import { catalogClientLogo, clientLogoNames } from '@patchbay/services'
import type { Register } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { assertCollaborativeMutation } from '../../runtime/collaborative-request'
import type {} from '../request-context'
import { workspaceServices } from './connection-authority'
import { result } from './result'

function userClients(context: Register['server']['requestContext']) {
  const { userClients: clients, identity } = workspaceServices(context)

  return { clients, identity }
}

export const personalAuthorizations = createServerFn({ method: 'GET' })
  .validator(workspaceIdSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const { clients, identity } = userClients(context)
      const authority = await identity.clientAuthority(getRequest().headers)

      return clients.authorizations(authority, data)
    })
  })

export const personalClientLogo = createServerFn({ method: 'GET' })
  .validator(personalClientTargetSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const { identity, clients } = userClients(context)
      const authority = await identity.clientAuthority(getRequest().headers)
      const registration = await clients.logoRegistration(authority, data)

      return catalogClientLogo(clientLogoNames(registration))
    })
  })

export const clientGrantEditor = createServerFn({ method: 'GET' })
  .validator(clientGrantEditorSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const { clients, identity } = userClients(context)
      const authority = await identity.clientAuthority(getRequest().headers)

      return clients.grantEditor(authority, data)
    })
  })

export const setClientWorkspaceAccess = createServerFn({ method: 'POST' })
  .validator(clientWorkspaceAccessSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const { headers } = getRequest()
      assertCollaborativeMutation(headers, context.origin)
      const { clients, identity } = userClients(context)
      const authority = await identity.clientAuthority(headers)

      return clients.setWorkspaceAccess(authority, data)
    })
  })

export const setClientWorkspaceLimit = createServerFn({ method: 'POST' })
  .validator(clientWorkspaceLimitSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const { headers } = getRequest()
      assertCollaborativeMutation(headers, context.origin)
      const { clients, identity } = userClients(context)
      const authority = await identity.clientAuthority(headers)

      return clients.setWorkspaceLimit(authority, data)
    })
  })

export const setClientSkillAccess = createServerFn({ method: 'POST' })
  .validator(clientSkillAccessSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const { headers } = getRequest()
      assertCollaborativeMutation(headers, context.origin)
      const { clients, identity } = userClients(context)
      const authority = await identity.clientAuthority(headers)

      return clients.setSkillAccess(authority, data)
    })
  })

export const renamePersonalAuthorization = createServerFn({ method: 'POST' })
  .validator(personalClientRenameSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const { headers } = getRequest()
      assertCollaborativeMutation(headers, context.origin)
      const { clients, identity } = userClients(context)
      const authority = await identity.clientAuthority(headers)

      return clients.renameAuthorization(authority, data)
    })
  })

export const revokePersonalAuthorization = createServerFn({ method: 'POST' })
  .validator(personalClientRevokeSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const { headers } = getRequest()
      assertCollaborativeMutation(headers, context.origin)
      const { clients, identity } = userClients(context)
      const authority = await identity.clientAuthority(headers)

      return clients.revokeAuthorization(authority, data)
    })
  })

export const deletePersonalAuthorization = createServerFn({ method: 'POST' })
  .validator(personalClientTargetSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const { headers } = getRequest()
      assertCollaborativeMutation(headers, context.origin)
      const { identity, clients } = userClients(context)
      const authority = await identity.clientAuthority(headers)

      return clients.deleteAuthorization(authority, data)
    })
  })
