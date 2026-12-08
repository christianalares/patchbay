import { z } from 'zod'

const id = z.string().min(1).max(128)
const epoch = z.string().regex(/^[a-f0-9]{64}$/)
const time = z.int().nonnegative().max(8_640_000_000_000_000)
const role = z.enum(['owner', 'admin', 'member'])
const githubId = z
  .string()
  .regex(/^[1-9][0-9]{0,15}$/)
  .refine((value) => Number.isSafeInteger(Number(value)))
const email = z
  .email()
  .max(320)
  .refine((value) => value === value.toLowerCase())
const dated = { createdAt: time, updatedAt: time }
const session = z.strictObject({
  id,
  token: z.string().min(1).max(4096),
  ipAddress: z.literal('').nullable(),
  userAgent: z.string().max(4096).nullable(),
  userId: id,
  setupContinuationId: z.uuid().nullable(),
  activeOrganizationId: id.nullable(),
  expiresAt: time,
  ...dated,
})
const verification = z.strictObject({
  id,
  identifier: z.string().min(1).max(512),
  value: z.string().min(1).max(16_384),
  expiresAt: time,
  ...dated,
})
const proof = z.strictObject({
  singleton: z.literal(1),
  digest: epoch,
  expiresAt: time,
  generation: z.int().nonnegative(),
})
const continuation = z.strictObject({
  id: z.uuid(),
  browserDigest: epoch,
  proofDigest: epoch,
  generation: z.int().nonnegative(),
})
const invitationConsent = z.strictObject({
  id: z.uuid(),
  sessionId: id,
  invitationId: z.uuid(),
  workspaceId: z.uuid(),
  githubAccountId: githubId,
  email,
  role,
  expiresAt: time,
})
const operator = z.strictObject({
  singleton: z.literal(1),
  userId: id,
  generation: z.int().positive(),
})

const accountInvitationRecord = z.strictObject({
  id: z.uuid(),
  email: z.union([z.literal(''), email]),
  createdAt: time,
  expiresAt: time,
  usedAt: time.nullable(),
  revokedAt: time.nullable(),
})

export const collaborativeResetTables = {
  account_invitation: accountInvitationRecord,
  workspace_invitation_consent: invitationConsent,
  collaborative_session: session,
  collaborative_verification: verification,
  operator_setup_continuation: continuation,
  operator_setup_proof: proof,
  installation_operator: operator,
}
