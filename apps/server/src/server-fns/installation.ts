import { createServerFn } from '@tanstack/react-start'
import type {} from '../request-context'

export const status = createServerFn({ method: 'GET' }).handler(({ context }) => {
  return {
    ...context.installation.getStatus(),
    githubConfigured: context.collaborativeAuth !== null,
  }
})
