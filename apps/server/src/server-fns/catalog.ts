import {
  catalogCreateSchema,
  catalogCreateWriteSchema,
  catalogForkSchema,
  catalogGuidanceSchema,
  catalogLocalWithdrawSchema,
  catalogSourcePreviewSchema,
  catalogSourceWriteSchema,
  catalogUpdateCancelSchema,
  catalogUpdatePreviewSchema,
} from '@patchbay/contracts'
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { connectionWorkspaceSchema } from '../lib/connection-workspace'
import {
  connectionAuthority,
  scopedInput,
  workspaceConnectionAuthority,
} from './connection-authority'
import { result } from './result'
export const guidance = createServerFn({ method: 'POST' })
  .validator(scopedInput(catalogGuidanceSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      const authority = await connectionAuthority(context, scope, true)

      return context.requireSqlite().installation.catalog.guidance(authority, context.origin, input)
    })
  })
export const browse = createServerFn({ method: 'GET' }).handler(({ context }) => {
  return result(async () => {
    const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)

    return context.requireSqlite().installation.catalog.browse(authority)
  })
})
export const providerOptions = createServerFn({ method: 'GET' })
  .validator(connectionWorkspaceSchema.optional())
  .handler(({ context, data }) => {
    return result(async () => {
      const authority = await connectionAuthority(context, data)

      return context.requireSqlite().installation.catalog.providerOptions(authority)
    })
  })
export const refresh = createServerFn({ method: 'POST' }).handler(({ context }) => {
  return result(async () => {
    context.requireSqlite().ownerAuth.assertBrowserMutation(getRequest().headers)
    const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)

    return context.requireSqlite().installation.catalog.refresh(authority, getRequest().signal)
  })
})
export const sourcePreview = createServerFn({ method: 'POST' })
  .validator(catalogSourcePreviewSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.requireSqlite().ownerAuth.assertBrowserMutation(getRequest().headers)
      const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)

      return context.requireSqlite().installation.catalog.sourcePreview(authority, data)
    })
  })
export const configure = createServerFn({ method: 'POST' })
  .validator(catalogSourceWriteSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.requireSqlite().ownerAuth.assertBrowserMutation(getRequest().headers)
      const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)

      return context.requireSqlite().installation.catalog.configure(authority, data)
    })
  })
export const createPreview = createServerFn({ method: 'POST' })
  .validator(scopedInput(catalogCreateSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      const authority = await connectionAuthority(context, scope, true)

      return context.requireSqlite().installation.catalog.createPreview(authority, input)
    })
  })
export const create = createServerFn({ method: 'POST' })
  .validator(scopedInput(catalogCreateWriteSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      const authority = await connectionAuthority(context, scope, true)

      return context.requireSqlite().installation.catalog.create(authority, input)
    })
  })
export const fork = createServerFn({ method: 'POST' })
  .validator(catalogForkSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.requireSqlite().ownerAuth.assertBrowserMutation(getRequest().headers)
      const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)

      return context.requireSqlite().installation.catalog.fork(authority, data)
    })
  })
export const withdraw = createServerFn({ method: 'POST' })
  .validator(catalogLocalWithdrawSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.requireSqlite().ownerAuth.assertBrowserMutation(getRequest().headers)
      const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)

      return context.requireSqlite().installation.catalog.withdrawLocal(authority, data)
    })
  })

export const updatePreview = createServerFn({ method: 'POST' })
  .validator(catalogUpdatePreviewSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.requireSqlite().ownerAuth.assertBrowserMutation(getRequest().headers)
      const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)

      return context.requireSqlite().installation.catalog.updatePreview(authority, data)
    })
  })
export const updateAttempt = createServerFn({ method: 'GET' })
  .validator(catalogUpdateCancelSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)

      return context.requireSqlite().installation.catalog.updateAttempt(authority, data)
    })
  })

export const library = createServerFn({ method: 'GET' })
  .validator(connectionWorkspaceSchema.optional())
  .handler(({ context, data }) =>
    result(async () => {
      if (context.workspaceServices) {
        const authority = await workspaceConnectionAuthority(
          context,
          context.workspaceServices.identity,
          data,
        )
        await authority.assertWorkspace('read')
        const { bundledWorkspaceApps } = await import('@patchbay/services')
        return bundledWorkspaceApps()
      }
      const authority = await connectionAuthority(context, data)
      const { providers } = context.requireSqlite().installation.catalog.providerOptions(authority)
      return providers
        .filter((provider) => provider.available && provider.status === 'compatible')
        .flatMap((provider) => {
          const setups =
            provider.origin === 'bundled' ? provider.setups.slice(0, 1) : provider.setups
          return setups.map((setup) => ({
            origin: provider.origin,
            providerId: provider.providerId,
            name: provider.name,
            summary: provider.summary,
            setupId: setup.id,
            available: true,
            profile: setup.profile,
            authentication: setup.authentication,
            multipleSetups: setups.length > 1,
            preset: null,
          }))
        })
    }),
  )
