import { z } from "zod";
import { ownerSetupSchema } from "./owner.js";

export const passwordProofSchema = z
  .string()
  .min(1, "Enter your current password.")
  .max(128);
export const managementCredentialCreateSchema = z.object({
  label: z.string().trim().min(1, "Enter a name.").max(100),
  days: z.number().int().min(1).max(90).default(30),
  password: passwordProofSchema,
});
export const managementCredentialIdSchema = z.object({
  id: z.string().regex(/^[a-f0-9]{32}$/),
});
export const ownerChangeSchema = ownerSetupSchema.extend({
  currentPassword: passwordProofSchema,
});
export const managementCredentialSummarySchema = z.object({
  id: z.string(),
  label: z.string(),
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  revokedAt: z.iso.datetime().nullable(),
  lastUsedAt: z.iso.datetime().nullable(),
});
