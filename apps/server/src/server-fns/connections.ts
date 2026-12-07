import {
  connectionConsolidateSchema,
  connectionEditSchema,
  connectionIdSchema,
  connectionProbeSchema,
  connectionRemoveSchema,
  connectionScopeAddSchema,
  connectionScopeRemoveSchema,
  connectionScopeReplaceSchema,
  connectionSettingsSchema,
  restoreWorkspaceConnectionReviewSchema,
  slackAppRegistrationWriteSchema,
  slackCliSelectionSchema,
  upstreamOAuthConfigureSchema,
} from '@patchbay/contracts'
import { builtInConnectionTools } from '@patchbay/services'
import { OperationError } from '@patchbay/utils'
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { connectionWorkspaceSchema } from '../lib/connection-workspace'
import {
  connectionAuthority,
  scopedInput,
  workspaceConnectionAuthority,
} from './connection-authority'
import { result } from './result'

export const builtIn = createServerFn({ method: 'GET' })
  .validator(connectionWorkspaceSchema.optional())
  .handler(({ context, data }) => {
    return result(async () => {
      if (context.workspaceServices) {
        await workspaceConnectionAuthority(context, context.workspaceServices.identity, data)

        return builtInConnectionTools('hosted')
      }

      const authority = await connectionAuthority(context, data)

      return builtInConnectionTools('workspaceId' in authority ? 'workspace' : 'owner')
    })
  })

export const list = createServerFn({ method: 'GET' })
  .validator(connectionWorkspaceSchema.optional())
  .handler(({ context, data }) => {
    return result(async () => {
      if (context.workspaceServices) {
        const { identity, connections } = context.workspaceServices
        const authority = await workspaceConnectionAuthority(context, identity, data)

        return connections.list(authority)
      }
      const authority = await connectionAuthority(context, data)

      return context.requireSqlite().installation.connections.list(authority)
    })
  })
export const slackCliProfiles = createServerFn({ method: 'GET' }).handler(({ context }) => {
  return result(async () => {
    const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)

    return context.requireSqlite().installation.slackCli.list(authority)
  })
})
export const connectSlack = createServerFn({ method: 'POST' })
  .validator(slackCliSelectionSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.requireSqlite().ownerAuth.assertBrowserMutation(getRequest().headers)
      const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)

      return context.requireSqlite().installation.slackCli.connect(authority, data)
    })
  })
export const inspect = createServerFn({ method: 'GET' })
  .validator(scopedInput(connectionIdSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      if (context.workspaceServices) {
        const { identity, connections } = context.workspaceServices
        const authority = await workspaceConnectionAuthority(context, identity, scope)

        return connections.inspect(authority, input.id)
      }
      const authority = await connectionAuthority(context, scope)

      return context.requireSqlite().installation.connections.inspect(authority, input.id)
    })
  })
export const restoreReview = createServerFn({ method: 'GET' })
  .validator(scopedInput(connectionIdSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      if (context.workspaceServices) {
        const { identity, connections } = context.workspaceServices
        const authority = await workspaceConnectionAuthority(context, identity, scope)

        return connections.workspaceConnectionReview(authority, input.id)
      }

      const authority = await connectionAuthority(context, scope)

      if (!('workspaceId' in authority)) {
        throw new OperationError('WORKSPACE_UNAVAILABLE', 'Workspace not found.')
      }

      return context
        .requireSqlite()
        .installation.restore.workspaceConnectionReview(authority, input.id)
    })
  })
export const confirmRestoreReview = createServerFn({ method: 'POST' })
  .validator(scopedInput(restoreWorkspaceConnectionReviewSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      if (context.workspaceServices) {
        const { identity, connections } = context.workspaceServices
        const authority = await workspaceConnectionAuthority(context, identity, scope, true)

        return connections.reviewWorkspaceConnection(authority, input)
      }

      const authority = await connectionAuthority(context, scope, true)

      if (!('workspaceId' in authority)) {
        throw new OperationError('WORKSPACE_UNAVAILABLE', 'Workspace not found.')
      }

      return context
        .requireSqlite()
        .installation.restore.reviewWorkspaceConnection(authority, input)
    })
  })
export const create = createServerFn({ method: 'POST' })
  .validator(scopedInput(connectionSettingsSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      if (context.workspaceServices) {
        const { identity, connections } = context.workspaceServices
        const authority = await workspaceConnectionAuthority(context, identity, scope, true)

        return connections.create(authority, input)
      }
      const authority = await connectionAuthority(context, scope, true)

      return context.requireSqlite().installation.connections.create(authority, input)
    })
  })
export const edit = createServerFn({ method: 'POST' })
  .validator(scopedInput(connectionEditSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      if (context.workspaceServices) {
        const { identity, connections } = context.workspaceServices
        const authority = await workspaceConnectionAuthority(context, identity, scope, true)

        return connections.edit(authority, input)
      }
      const authority = await connectionAuthority(context, scope, true)

      return context.requireSqlite().installation.connections.edit(authority, input)
    })
  })
export const probe = createServerFn({ method: 'POST' })
  .validator(scopedInput(connectionProbeSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      if (context.workspaceServices) {
        const { identity, connections } = context.workspaceServices
        const authority = await workspaceConnectionAuthority(context, identity, scope, true)

        return connections.probe(authority, input.id, input.enableGmailAttachments)
      }
      const authority = await connectionAuthority(context, scope, true)

      return context
        .requireSqlite()
        .installation.connections.probe(authority, input.id, input.enableGmailAttachments)
    })
  })
export const remove = createServerFn({ method: 'POST' })
  .validator(scopedInput(connectionRemoveSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      if (context.workspaceServices) {
        const { identity, connections } = context.workspaceServices
        const authority = await workspaceConnectionAuthority(context, identity, scope, true)

        return connections.remove(authority, input.id, input.revision)
      }
      const authority = await connectionAuthority(context, scope, true)

      return context
        .requireSqlite()
        .installation.connections.remove(authority, input.id, input.revision)
    })
  })

export const oauthStatus = createServerFn({ method: 'GET' })
  .validator(scopedInput(connectionIdSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      const authority = await connectionAuthority(context, scope)

      return context
        .requireSqlite()
        .installation.upstreamOAuth.status(authority, input.id, context.origin)
    })
  })
export const configureOAuth = createServerFn({ method: 'POST' })
  .validator(scopedInput(upstreamOAuthConfigureSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      const authority = await connectionAuthority(context, scope, true)

      return context
        .requireSqlite()
        .installation.upstreamOAuth.configure(
          authority,
          context.origin,
          context.upstreamOAuthDevelopment,
          input,
        )
    })
  })

export const addScope = createServerFn({ method: 'POST' })
  .validator(connectionScopeAddSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.requireSqlite().ownerAuth.assertBrowserMutation(getRequest().headers)
      const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)

      return context.requireSqlite().installation.connections.addScope(authority, data)
    })
  })
export const removeScope = createServerFn({ method: 'POST' })
  .validator(connectionScopeRemoveSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.requireSqlite().ownerAuth.assertBrowserMutation(getRequest().headers)
      const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)

      return context.requireSqlite().installation.connections.removeScope(authority, data)
    })
  })
export const replaceScope = createServerFn({ method: 'POST' })
  .validator(scopedInput(connectionScopeReplaceSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      const authority = await connectionAuthority(context, scope, true)

      return context.requireSqlite().installation.connections.replaceScope(authority, input)
    })
  })
export const consolidate = createServerFn({ method: 'POST' })
  .validator(connectionConsolidateSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.requireSqlite().ownerAuth.assertBrowserMutation(getRequest().headers)
      const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)

      return context.requireSqlite().installation.connections.consolidate(authority, data)
    })
  })

export const slackApp = createServerFn({ method: 'GET' }).handler(({ context }) => {
  return result(async () => {
    const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)

    return context.requireSqlite().installation.upstreamOAuth.appRegistration(authority)
  })
})
export const saveSlackApp = createServerFn({ method: 'POST' })
  .validator(slackAppRegistrationWriteSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.requireSqlite().ownerAuth.assertBrowserMutation(getRequest().headers)
      const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)

      return context.requireSqlite().installation.upstreamOAuth.saveAppRegistration(authority, data)
    })
  })
