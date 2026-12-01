import { browserOwnerSetupSchema } from '@patchbay/contracts'
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import type {} from '../request-context'
import { result } from './result'

export const current = createServerFn({ method: 'GET' }).handler(({ context }) => {
  const request = getRequest()

  return result(() => context.requireSqlite().ownerAuth.currentOwner(request.headers))
})
export const setup = createServerFn({ method: 'POST' })
  .validator(browserOwnerSetupSchema)
  .handler(({ data, context }) => {
    const request = getRequest()

    return result(() => {
      return context.requireSqlite().ownerAuth.setup(data, request.headers, context.peer)
    })
  })
