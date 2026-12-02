import { createServerFn } from '@tanstack/react-start'
import type {} from '../request-context'

export const status = createServerFn({ method: 'GET' }).handler(async ({ context }) => {
  const status = await context.installationStatus()

  return {
    ...status,
    signupsEnabled: context.identity?.signupsEnabled,
    githubConfigured: context.identity !== null,
  }
})
