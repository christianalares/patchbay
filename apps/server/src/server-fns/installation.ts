import { createServerFn } from '@tanstack/react-start'
import type {} from '../request-context'

export const status = createServerFn({ method: 'GET' }).handler(async ({ context }) => {
  const signupsEnabled = context.identity?.signupsEnabled
  if (signupsEnabled !== undefined) {
    return {
      mode: 'collaborative' as const,
      githubConfigured: true,
      signupsEnabled,
      setup: undefined,
    }
  }

  return {
    ...(await context.installationStatus()),
    signupsEnabled: undefined,
    githubConfigured: context.identity !== null,
  }
})
