import { z } from 'zod'

const token = (prefix: string) => {
  return z
    .string()
    .min(prefix.length + 8)
    .max(1536)
    .regex(new RegExp(`^${prefix}[A-Za-z0-9+/_=.-]+$`))
}
export const slackSessionSchema = z.strictObject({
  workspaceUrl: z.url().max(2048),
  teamId: z
    .string()
    .max(100)
    .regex(/^T[A-Z0-9]+$/),
  userId: z
    .string()
    .max(100)
    .regex(/^[UW][A-Z0-9]+$/),
  xoxc: token('xoxc-'),
  xoxd: token('xoxd-'),
})
const destination = {
  id: z.uuid().optional(),
  revision: z.int().positive().optional(),
}
export const slackSessionImportSchema = slackSessionSchema.extend({
  name: z.string().trim().min(1).max(100),
  ...destination,
})
export const slackCliSelectionSchema = z.strictObject({
  profile: z.string().min(1).max(200),
  sourceRevision: z.string().regex(/^[a-f0-9]{64}$/),
  name: z.string().trim().min(1).max(100),
  ...destination,
})
