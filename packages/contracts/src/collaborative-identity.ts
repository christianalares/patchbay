import { z } from 'zod'

export const operatorProofPurposeSchema = z.enum(['setup', 'recovery'])
export type OperatorProofPurpose = z.infer<typeof operatorProofPurposeSchema>

export const publicSignupSettingsSchema = z.strictObject({
  publicSignup: z.boolean(),
})

export const invitationEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.union([z.literal(''), z.email('Enter a valid email address.').max(254)]))

export const accountInvitationSchema = z.strictObject({
  email: invitationEmailSchema.default(''),
})

export const accountInvitationCreateSchema = accountInvitationSchema.extend({
  personalId: z.uuid(),
})

export const operatorSetupSchema = z.object({
  code: z.string().trim().min(1, 'Enter the private code.').max(100),
})

export const githubAuthorizationSchema = z.object({
  url: z.url().refine((value) => {
    if (!URL.canParse(value)) {
      return false
    }

    const url = new URL(value)

    return (
      url.origin === 'https://github.com' &&
      url.pathname === '/login/oauth/authorize' &&
      !url.username &&
      !url.password
    )
  }),
})

export const operatorConfirmationInputSchema = z.object({
  githubAccountId: z.string().regex(/^[1-9][0-9]{0,15}$/),
})

export const personalWorkspaceSchema = z.object({
  id: z.uuid(),
  email: z.email(),
  githubLogin: z.string(),
  installationOperator: z.boolean(),
  canInviteAccounts: z.boolean(),
})

export const operatorConfirmationSchema = personalWorkspaceSchema
  .pick({
    email: true,
    githubLogin: true,
  })
  .extend(operatorConfirmationInputSchema.shape)
