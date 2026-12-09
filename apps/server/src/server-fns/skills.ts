import {
  dashboardSkillDeleteSchema,
  dashboardSkillSetStatusSchema,
  skillLibraryInputSchema,
  skillLocalSyncPrefixInputSchema,
} from '@patchbay/contracts'
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { assertCollaborativeMutation } from '../../runtime/collaborative-request'
import type {} from '../request-context'
import { workspaceServices } from './connection-authority'
import { result } from './result'

export const library = createServerFn({ method: 'GET' })
  .validator(skillLibraryInputSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const { identity, skills } = workspaceServices(context)
      const authority = await identity.clientAuthority(getRequest().headers)

      return skills.library(authority, data)
    })
  })

export const setStatus = createServerFn({ method: 'POST' })
  .validator(dashboardSkillSetStatusSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const { headers } = getRequest()
      assertCollaborativeMutation(headers, context.origin)
      const { identity, skills } = workspaceServices(context)
      const authority = await identity.clientAuthority(headers)

      return skills.setStatus(authority, data)
    })
  })

export const setLocalSyncPrefix = createServerFn({ method: 'POST' })
  .validator(skillLocalSyncPrefixInputSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const { headers } = getRequest()
      assertCollaborativeMutation(headers, context.origin)
      const { identity, skills } = workspaceServices(context)
      const authority = await identity.clientAuthority(headers)

      return skills.setLocalSyncPrefix(authority, data)
    })
  })

export const deleteSkill = createServerFn({ method: 'POST' })
  .validator(dashboardSkillDeleteSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const { headers } = getRequest()
      assertCollaborativeMutation(headers, context.origin)
      const { identity, skills } = workspaceServices(context)
      const authority = await identity.clientAuthority(headers)

      return skills.deleteSkill(authority, data)
    })
  })
