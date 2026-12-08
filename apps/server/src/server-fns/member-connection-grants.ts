import {
  connectionAccessMatrixSchema,
  memberConnectionGrantSaveSchema,
  memberConnectionGrantTargetSchema,
} from '@patchbay/contracts'
import { createServerFn } from '@tanstack/react-start'
import { setResponseHeader } from '@tanstack/react-start/server'
import {
  scopedInput,
  workspaceConnectionAuthority,
  workspaceServices,
} from './connection-authority'
import { result } from './result'

export const matrix = createServerFn({ method: 'GET' })
  .validator(scopedInput(connectionAccessMatrixSchema))
  .handler(({ context, data: { scope, input } }) => {
    setResponseHeader('Cache-Control', 'no-store')

    return result(async () => {
      const workspace = workspaceServices(context)
      const { identity, memberConnectionGrants } = workspace
      const authority = await workspaceConnectionAuthority(context, identity, scope)

      return memberConnectionGrants.matrix(authority, input)
    })
  })

export const save = createServerFn({ method: 'POST' })
  .validator(scopedInput(memberConnectionGrantSaveSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      const workspace = workspaceServices(context)
      const { identity, memberConnectionGrants } = workspace
      const authority = await workspaceConnectionAuthority(context, identity, scope, true)

      return memberConnectionGrants.save(authority, input)
    })
  })

export const remove = createServerFn({ method: 'POST' })
  .validator(scopedInput(memberConnectionGrantTargetSchema))
  .handler(({ context, data: { scope, input } }) => {
    return result(async () => {
      const workspace = workspaceServices(context)
      const { identity, memberConnectionGrants } = workspace
      const authority = await workspaceConnectionAuthority(context, identity, scope, true)

      return memberConnectionGrants.remove(authority, input)
    })
  })
