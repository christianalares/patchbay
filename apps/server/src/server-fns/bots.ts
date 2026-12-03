import {
  botCreateSchema,
  botIdSchema,
  botTokenCreateSchema,
  botTokenIdSchema,
  botTokenRotateSchema,
  botUpdateSchema,
} from '@patchbay/contracts'
import type { Installation } from '@patchbay/services'
import { OperationError } from '@patchbay/utils'
import { createServerFn } from '@tanstack/react-start'
import { setResponseHeader } from '@tanstack/react-start/server'
import { z } from 'zod'
import {
  connectionAuthority,
  scopedInput,
  workspaceConnectionAuthority,
} from './connection-authority'
import { result } from './result'

function botService(installation: Installation) {
  setResponseHeader('Cache-Control', 'private, no-store')

  if (!installation.bots) {
    throw new OperationError('WORKSPACE_UNAVAILABLE', 'Workspace not found.')
  }

  return installation.bots
}

export const list = createServerFn({ method: 'GET' })
  .validator(scopedInput(z.strictObject({})))
  .handler(({ context, data: { scope } }) => {
    return result(async () => {
      if (context.workspaceServices) {
        setResponseHeader('Cache-Control', 'private, no-store')
        const { identity, bots } = context.workspaceServices
        const authority = await workspaceConnectionAuthority(context, identity, scope)

        return bots.list(authority)
      }

      const bots = botService(context.requireSqlite().installation)
      const authority = await connectionAuthority(context, scope)

      return bots.list(authority)
    })
  })

export const inspect = createServerFn({ method: 'GET' })
  .validator(scopedInput(botIdSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      if (context.workspaceServices) {
        setResponseHeader('Cache-Control', 'private, no-store')
        const { identity, bots } = context.workspaceServices
        const authority = await workspaceConnectionAuthority(context, identity, scope)

        const saved = await bots.inspect(authority, input)

        return { ...saved, resource: `${context.origin}/mcp` }
      }

      const bots = botService(context.requireSqlite().installation)
      const authority = await connectionAuthority(context, scope)
      const saved = bots.inspect(authority, input)

      return { ...saved, resource: `${context.consumerOrigin}/mcp` }
    })
  })

export const create = createServerFn({ method: 'POST' })
  .validator(scopedInput(botCreateSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      if (context.workspaceServices) {
        setResponseHeader('Cache-Control', 'private, no-store')
        const { identity, bots } = context.workspaceServices
        const authority = await workspaceConnectionAuthority(context, identity, scope, true)

        return bots.create(authority, input)
      }

      const bots = botService(context.requireSqlite().installation)
      const authority = await connectionAuthority(context, scope, true)

      return bots.create(authority, input)
    })
  })

export const update = createServerFn({ method: 'POST' })
  .validator(scopedInput(botUpdateSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      if (context.workspaceServices) {
        setResponseHeader('Cache-Control', 'private, no-store')
        const { identity, bots } = context.workspaceServices
        const authority = await workspaceConnectionAuthority(context, identity, scope, true)

        return bots.update(authority, input)
      }

      const bots = botService(context.requireSqlite().installation)
      const authority = await connectionAuthority(context, scope, true)

      return bots.update(authority, input)
    })
  })

export const remove = createServerFn({ method: 'POST' })
  .validator(scopedInput(botIdSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      if (context.workspaceServices) {
        setResponseHeader('Cache-Control', 'private, no-store')
        const { identity, bots } = context.workspaceServices
        const authority = await workspaceConnectionAuthority(context, identity, scope, true)

        return bots.remove(authority, input)
      }

      const bots = botService(context.requireSqlite().installation)
      const authority = await connectionAuthority(context, scope, true)

      return bots.remove(authority, input)
    })
  })

export const issue = createServerFn({ method: 'POST' })
  .validator(scopedInput(botTokenCreateSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      if (context.workspaceServices) {
        setResponseHeader('Cache-Control', 'private, no-store')
        const { identity, bots } = context.workspaceServices
        const authority = await workspaceConnectionAuthority(context, identity, scope, true)

        return bots.issue(authority, input)
      }

      const bots = botService(context.requireSqlite().installation)
      const authority = await connectionAuthority(context, scope, true)

      return bots.issue(authority, input)
    })
  })

export const rotate = createServerFn({ method: 'POST' })
  .validator(scopedInput(botTokenRotateSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      if (context.workspaceServices) {
        setResponseHeader('Cache-Control', 'private, no-store')
        const { identity, bots } = context.workspaceServices
        const authority = await workspaceConnectionAuthority(context, identity, scope, true)

        return bots.rotate(authority, input)
      }

      const bots = botService(context.requireSqlite().installation)
      const authority = await connectionAuthority(context, scope, true)

      return bots.rotate(authority, input)
    })
  })

export const reveal = createServerFn({ method: 'POST' })
  .validator(scopedInput(botTokenIdSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      if (context.workspaceServices) {
        setResponseHeader('Cache-Control', 'private, no-store')
        const { identity, bots } = context.workspaceServices
        const authority = await workspaceConnectionAuthority(context, identity, scope, true)

        return bots.reveal(authority, input)
      }

      const bots = botService(context.requireSqlite().installation)
      const authority = await connectionAuthority(context, scope, true)

      return bots.reveal(authority, input)
    })
  })

export const revoke = createServerFn({ method: 'POST' })
  .validator(scopedInput(botTokenIdSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      if (context.workspaceServices) {
        setResponseHeader('Cache-Control', 'private, no-store')
        const { identity, bots } = context.workspaceServices
        const authority = await workspaceConnectionAuthority(context, identity, scope, true)

        return bots.revoke(authority, input)
      }

      const bots = botService(context.requireSqlite().installation)
      const authority = await connectionAuthority(context, scope, true)

      return bots.revoke(authority, input)
    })
  })

export const deleteRevoked = createServerFn({ method: 'POST' })
  .validator(scopedInput(botTokenIdSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      if (context.workspaceServices) {
        setResponseHeader('Cache-Control', 'private, no-store')
        const { identity, bots } = context.workspaceServices
        const authority = await workspaceConnectionAuthority(context, identity, scope, true)

        return bots.deleteRevoked(authority, input)
      }

      const bots = botService(context.requireSqlite().installation)
      const authority = await connectionAuthority(context, scope, true)

      return bots.deleteRevoked(authority, input)
    })
  })
