import { z } from 'zod'

const time = z.int().nonnegative().max(8_640_000_000_000_000)
const revision = z
  .int()
  .positive()
  .max(Number.MAX_SAFE_INTEGER - 1)
const hex = z.string().regex(/^[a-f0-9]{64}$/)
const provenanceBinding = {
  connectionId: z.uuid(),
  scopeId: z.uuid().nullable(),
  generation: revision,
  memberId: z.string().min(1).max(128),
  userId: z.string().min(1).max(128),
  provider: z.strictObject({
    issuer: z.string().max(2048).optional(),
    resource: z.string().max(2048).optional(),
    subject: z.string().max(2048).optional(),
  }),
}
export const restoredCredentialProvenanceSchema = z.discriminatedUnion('authority', [
  z.strictObject({ ...provenanceBinding, authority: z.literal('member') }),
  z.strictObject({
    ...provenanceBinding,
    authority: z.literal('team'),
    attestation: z.strictObject({
      endpoint: z.url().max(2048),
      resource: z.string().min(1).max(2048),
      independent: z.literal(true),
    }),
  }),
])
export const restoredConsumerRecordSchema = z.strictObject({
  id: hex,
  model: z.string().min(1).max(4096),
  payload: z.string().max(1024 * 1024),
  expiresAt: time.nullable(),
  consumedAt: time.nullable(),
  grantId: hex.nullable(),
  uid: hex.nullable(),
})
export function camelRestoreRecord(value: unknown) {
  const parsed = z.record(z.string(), z.unknown()).parse(value)

  return Object.fromEntries(
    Object.entries(parsed).map(([key, item]) => {
      return [key.replace(/_([a-z])/g, (_match, char: string) => char.toUpperCase()), item]
    }),
  )
}
