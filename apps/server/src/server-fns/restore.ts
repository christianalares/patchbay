import { restoreReviewSchema } from '@patchbay/contracts'
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { result } from './result'

export const review = createServerFn({ method: 'POST' })
  .validator(restoreReviewSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.requireSqlite().ownerAuth.assertBrowserMutation(getRequest().headers)
      const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)
      const { kind, ...input } = data

      if (kind === 'catalog') {
        return context
          .requireSqlite()
          .installation.catalog.reviewRestore(authority, input, context.peer)
      }

      return context.requireSqlite().installation.restore[kind](authority, input, context.peer)
    })
  })
