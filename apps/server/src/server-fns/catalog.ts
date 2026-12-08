import { bundledOAuthCreateSchema, bundledOpenapiCreateSchema } from '@patchbay/contracts'
import { createServerFn } from '@tanstack/react-start'
import { connectionWorkspaceSchema } from '../lib/connection-workspace'
import {
  scopedInput,
  workspaceConnectionAuthority,
  workspaceServices,
} from './connection-authority'
import { result } from './result'
export const createBundledOpenapi = createServerFn({ method: 'POST' })
  .validator(scopedInput(bundledOpenapiCreateSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      const { identity, connections } = workspaceServices(context)
      const authority = await workspaceConnectionAuthority(context, identity, scope, true)
      return connections.createBundledOpenapi(authority, input)
    })
  })
export const createBundledOAuth = createServerFn({ method: 'POST' })
  .validator(scopedInput(bundledOAuthCreateSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      const { identity, connections } = workspaceServices(context)
      const authority = await workspaceConnectionAuthority(context, identity, scope, true)
      return connections.createBundledOAuth(authority, input)
    })
  })
export const library = createServerFn({ method: 'GET' })
  .validator(connectionWorkspaceSchema.optional())
  .handler(({ context, data }) => {
    return result(async () => {
      const workspace = workspaceServices(context)
      const authority = await workspaceConnectionAuthority(context, workspace.identity, data)
      return workspace.connections.appLibrary(authority)
    })
  })
