import { activityListSchema } from '@patchbay/contracts'
import { createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'
import { result } from './result'

export const list = createServerFn({ method: 'GET' })
  .validator(activityListSchema)
  .handler(({ context, data }) => {
    setResponseHeader('Cache-Control', 'no-store')

    return result(async () => {
      const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)

      return context.requireSqlite().installation.activity.list(authority, data)
    })
  })
