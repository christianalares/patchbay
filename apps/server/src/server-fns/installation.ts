import { createServerFn } from '@tanstack/react-start'
import type {} from '../request-context'

export const status = createServerFn({ method: 'GET' }).handler(async ({ context }) => {
  return {
    ...(await context.installationStatus()),
    githubConfigured: context.identity !== null,
  }
})
