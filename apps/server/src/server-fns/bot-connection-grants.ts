import {
  botConnectionGrantSaveSchema,
  botConnectionGrantTargetSchema,
  connectionAccessMatrixSchema,
} from '@patchbay/contracts'
import { createServerFn } from '@tanstack/react-start'
import { setResponseHeader } from '@tanstack/react-start/server'
import {
  connectionAuthority,
  scopedInput,
  workspaceConnectionAuthority,
} from './connection-authority'
import { result } from './result'

export const matrix = createServerFn({ method: 'GET' })
  .validator(scopedInput(connectionAccessMatrixSchema))
  .handler(({ context, data: { scope, input } }) => {
    setResponseHeader('Cache-Control', 'no-store')

    return result(async () => {
      if (context.workspaceServices) {
        const { identity, botConnectionGrants } = context.workspaceServices
        const authority = await workspaceConnectionAuthority(context, identity, scope)

        return botConnectionGrants.matrix(authority, input)
      }

      const authority = await connectionAuthority(context, scope)

      return context.requireSqlite().installation.botConnectionGrants.matrix(authority, input)
    })
  })

export const save = createServerFn({ method: 'POST' })
  .validator(scopedInput(botConnectionGrantSaveSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      if (context.workspaceServices) {
        const { identity, botConnectionGrants } = context.workspaceServices
        const authority = await workspaceConnectionAuthority(context, identity, scope, true)

        return botConnectionGrants.save(authority, input)
      }

      const authority = await connectionAuthority(context, scope, true)

      return context.requireSqlite().installation.botConnectionGrants.save(authority, input)
    })
  })

export const remove = createServerFn({ method: 'POST' })
  .validator(scopedInput(botConnectionGrantTargetSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      if (context.workspaceServices) {
        const { identity, botConnectionGrants } = context.workspaceServices
        const authority = await workspaceConnectionAuthority(context, identity, scope, true)

        return botConnectionGrants.remove(authority, input)
      }

      const authority = await connectionAuthority(context, scope, true)

      return context.requireSqlite().installation.botConnectionGrants.remove(authority, input)
    })
  })
