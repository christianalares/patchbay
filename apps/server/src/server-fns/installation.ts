import { createServerFn } from '@tanstack/react-start'
import type {} from '../request-context'

export const status = createServerFn({ method: 'GET' }).handler(async ({ context }) => {
  const status = await context.installationStatus()

  const publicSignup = await context.identity?.publicSignupAllowed()

  return {
    ...status,
    publicSignup: publicSignup ?? false,
    operatorRecoveryAvailable: context.operatorRecoveryAvailable,
    githubConfigured: context.identity !== null,
  }
})
