import {
  toolClassificationWriteSchema,
  toolPolicyInventorySchema,
  toolPolicySaveSchema,
  toolPolicyWriteSchema,
} from '@patchbay/contracts'
import { createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'
import { connectionWorkspaceSchema } from '../lib/connection-workspace'
import { connectionAuthority, scopedInput } from './connection-authority'
import { result } from './result'

export const inventory = createServerFn({ method: 'GET' })
  .validator(toolPolicyInventorySchema)
  .handler(({ context, data }) => {
    setResponseHeader('Cache-Control', 'no-store')

    return result(async () => {
      const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)

      return context.requireSqlite().installation.toolPolicies.inventory(authority, data)
    })
  })
export const write = createServerFn({ method: 'POST' })
  .validator(toolPolicyWriteSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.requireSqlite().ownerAuth.assertBrowserMutation(getRequest().headers)
      const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)

      return context.requireSqlite().installation.toolPolicies.write(authority, data)
    })
  })
export const classify = createServerFn({ method: 'POST' })
  .validator(toolClassificationWriteSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.requireSqlite().ownerAuth.assertBrowserMutation(getRequest().headers)
      const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)

      return context.requireSqlite().installation.toolPolicies.classify(authority, data)
    })
  })

export const classifyWorkspace = createServerFn({ method: 'POST' })
  .validator(
    scopedInput(toolClassificationWriteSchema).extend({
      scope: connectionWorkspaceSchema,
    }),
  )
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      const authority = await connectionAuthority(context, scope, true)

      return context.requireSqlite().installation.toolPolicies.classify(authority, input)
    })
  })

export const save = createServerFn({ method: 'POST' })
  .validator(toolPolicySaveSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.requireSqlite().ownerAuth.assertBrowserMutation(getRequest().headers)
      const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)

      return context.requireSqlite().installation.toolPolicies.save(authority, data)
    })
  })
