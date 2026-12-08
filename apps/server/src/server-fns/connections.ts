import {
  connectionEditSchema,
  connectionIdSchema,
  connectionProbeSchema,
  connectionRemoveSchema,
  connectionSettingsSchema,
  restoreWorkspaceConnectionReviewSchema,
} from '@patchbay/contracts'
import { builtInConnectionTools } from '@patchbay/services'
import { createServerFn } from '@tanstack/react-start'
import { connectionWorkspaceSchema } from '../lib/connection-workspace'
import {
  scopedInput,
  workspaceConnectionAuthority,
  workspaceServices,
} from './connection-authority'
import { result } from './result'

export const builtIn = createServerFn({ method: 'GET' })
  .validator(connectionWorkspaceSchema.optional())
  .handler(({ context, data }) => {
    return result(async () => {
      const workspace = workspaceServices(context)
      await workspaceConnectionAuthority(context, workspace.identity, data)

      return builtInConnectionTools()
    })
  })

export const list = createServerFn({ method: 'GET' })
  .validator(connectionWorkspaceSchema.optional())
  .handler(({ context, data }) => {
    return result(async () => {
      const workspace = workspaceServices(context)
      const { identity, connections } = workspace
      const authority = await workspaceConnectionAuthority(context, identity, data)

      return connections.list(authority)
    })
  })
export const inspect = createServerFn({ method: 'GET' })
  .validator(scopedInput(connectionIdSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      const workspace = workspaceServices(context)
      const { identity, connections } = workspace
      const authority = await workspaceConnectionAuthority(context, identity, scope)

      return connections.inspect(authority, input.id)
    })
  })
export const restoreReview = createServerFn({ method: 'GET' })
  .validator(scopedInput(connectionIdSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      const workspace = workspaceServices(context)
      const { identity, connections } = workspace
      const authority = await workspaceConnectionAuthority(context, identity, scope)

      return connections.workspaceConnectionReview(authority, input.id)
    })
  })
export const confirmRestoreReview = createServerFn({ method: 'POST' })
  .validator(scopedInput(restoreWorkspaceConnectionReviewSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      const workspace = workspaceServices(context)
      const { identity, connections } = workspace
      const authority = await workspaceConnectionAuthority(context, identity, scope, true)

      return connections.reviewWorkspaceConnection(authority, input)
    })
  })
export const create = createServerFn({ method: 'POST' })
  .validator(scopedInput(connectionSettingsSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      const workspace = workspaceServices(context)
      const { identity, connections } = workspace
      const authority = await workspaceConnectionAuthority(context, identity, scope, true)

      return connections.create(authority, input)
    })
  })
export const edit = createServerFn({ method: 'POST' })
  .validator(scopedInput(connectionEditSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      const workspace = workspaceServices(context)
      const { identity, connections } = workspace
      const authority = await workspaceConnectionAuthority(context, identity, scope, true)

      return connections.edit(authority, input)
    })
  })
export const probe = createServerFn({ method: 'POST' })
  .validator(scopedInput(connectionProbeSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      const workspace = workspaceServices(context)
      const { identity, connections } = workspace
      const authority = await workspaceConnectionAuthority(context, identity, scope, true)

      return connections.probe(authority, input.id, input.enableGmailAttachments)
    })
  })
export const remove = createServerFn({ method: 'POST' })
  .validator(scopedInput(connectionRemoveSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      const workspace = workspaceServices(context)
      const { identity, connections } = workspace
      const authority = await workspaceConnectionAuthority(context, identity, scope, true)

      return connections.remove(authority, input.id, input.revision)
    })
  })
