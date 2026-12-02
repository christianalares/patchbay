import {
  accessGroupCreateSchema,
  accessGroupGrantRemoveSchema,
  accessGroupGrantSchema,
  accessGroupIdSchema,
  accessGroupRenameSchema,
  accessGroupResetSchema,
  accessGroupWriteSchema,
  clientAuthorizationRevokeSchema,
  enrollmentRevealSchema,
} from '@patchbay/contracts'
import { createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'
import { result } from './result'

export const list = createServerFn({ method: 'GET' }).handler(({ context }) => {
  return result(async () => {
    const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)

    return context.requireSqlite().installation.accessGroups.list(authority)
  })
})
export const inspect = createServerFn({ method: 'GET' })
  .validator(accessGroupIdSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)
      const group = context.requireSqlite().installation.accessGroups.inspect(authority, data.id)
      const privateResource = `${context.consumerOrigin}/mcp/${group.id}`
      const publicResource =
        context.publicConsumer?.accessGroupId === group.id
          ? `${context.publicConsumer.origin}/mcp/${group.id}`
          : undefined

      return {
        ...group,
        resource: publicResource ?? privateResource,
        privateResource: publicResource ? privateResource : undefined,
      }
    })
  })
export const create = createServerFn({ method: 'POST' })
  .validator(accessGroupCreateSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.requireSqlite().ownerAuth.assertBrowserMutation(getRequest().headers)
      const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)

      return context.requireSqlite().installation.accessGroups.create(authority, data)
    })
  })
export const rename = createServerFn({ method: 'POST' })
  .validator(accessGroupRenameSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.requireSqlite().ownerAuth.assertBrowserMutation(getRequest().headers)
      const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)

      return context.requireSqlite().installation.accessGroups.rename(authority, data)
    })
  })
export const remove = createServerFn({ method: 'POST' })
  .validator(accessGroupWriteSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.requireSqlite().ownerAuth.assertBrowserMutation(getRequest().headers)
      const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)

      return context.requireSqlite().installation.accessGroups.remove(authority, data)
    })
  })
export const grant = createServerFn({ method: 'POST' })
  .validator(accessGroupGrantSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.requireSqlite().ownerAuth.assertBrowserMutation(getRequest().headers)
      const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)

      return context.requireSqlite().installation.accessGroups.grant(authority, data)
    })
  })
export const removeGrant = createServerFn({ method: 'POST' })
  .validator(accessGroupGrantRemoveSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.requireSqlite().ownerAuth.assertBrowserMutation(getRequest().headers)
      const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)

      return context.requireSqlite().installation.accessGroups.removeGrant(authority, data)
    })
  })

export const authorizations = createServerFn({ method: 'GET' })
  .validator(accessGroupIdSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)

      return context.requireSqlite().installation.consumer.authorizations(authority, data)
    })
  })
export const revokeAuthorization = createServerFn({ method: 'POST' })
  .validator(clientAuthorizationRevokeSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.requireSqlite().ownerAuth.assertBrowserMutation(getRequest().headers)
      const authority = await context
        .requireSqlite()
        .ownerAuth.authorize(getRequest().headers, true)

      return context.requireSqlite().installation.consumer.revokeAuthorization(authority, data)
    })
  })
export const reveal = createServerFn({ method: 'POST' })
  .validator(enrollmentRevealSchema)
  .handler(({ context, data }) => {
    setResponseHeader('Cache-Control', 'no-store')

    return result(async () => {
      context.requireSqlite().ownerAuth.assertBrowserMutation(getRequest().headers)
      const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)

      return context.requireSqlite().installation.consumer.reveal(authority, data, context.peer)
    })
  })

export const resetAccess = createServerFn({ method: 'POST' })
  .validator(accessGroupResetSchema)
  .handler(({ context, data }) => {
    setResponseHeader('Cache-Control', 'no-store')

    return result(async () => {
      context.requireSqlite().ownerAuth.assertBrowserMutation(getRequest().headers)
      const authority = await context
        .requireSqlite()
        .ownerAuth.authorize(getRequest().headers, true)

      return context
        .requireSqlite()
        .installation.consumer.resetAccess(authority, data, context.peer)
    })
  })
