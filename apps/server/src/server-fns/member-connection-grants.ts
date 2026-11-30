import {
  connectionAccessMatrixSchema,
  memberConnectionGrantSaveSchema,
  memberConnectionGrantTargetSchema,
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
        const { identity, memberConnectionGrants } = context.workspaceServices
        const authority = await workspaceConnectionAuthority(context, identity, scope)

        return memberConnectionGrants.matrix(authority, input)
      }
      const authority = await connectionAuthority(context, scope)

      return context.requireSqlite().installation.memberConnectionGrants.matrix(authority, input)
    })
  })

export const save = createServerFn({ method: 'POST' })
  .validator(scopedInput(memberConnectionGrantSaveSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      if (context.workspaceServices) {
        const { identity, memberConnectionGrants } = context.workspaceServices
        const authority = await workspaceConnectionAuthority(context, identity, scope, true)

        return memberConnectionGrants.save(authority, input)
      }
      const authority = await connectionAuthority(context, scope, true)

      return context.requireSqlite().installation.memberConnectionGrants.save(authority, input)
    })
  })

export const remove = createServerFn({ method: 'POST' })
  .validator(scopedInput(memberConnectionGrantTargetSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      if (context.workspaceServices) {
        const { identity, memberConnectionGrants } = context.workspaceServices
        const authority = await workspaceConnectionAuthority(context, identity, scope, true)

        return memberConnectionGrants.remove(authority, input)
      }
      const authority = await connectionAuthority(context, scope, true)

      return context.requireSqlite().installation.memberConnectionGrants.remove(authority, input)
    })
  })
