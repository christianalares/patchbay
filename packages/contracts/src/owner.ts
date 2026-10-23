import { z } from "zod";

export const ownerIdentifierSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email().max(254));
export const ownerPasswordSchema = z
  .string()
  .min(15, "Use at least 15 characters.")
  .max(128);
export const ownerSetupSchema = z.object({
  identifier: ownerIdentifierSchema,
  password: ownerPasswordSchema,
});
export const browserOwnerSetupSchema = ownerSetupSchema.extend({
  code: z.string().min(1, "Enter the private setup code.").max(128),
});
export const ownerLoginSchema = z.object({
  email: ownerIdentifierSchema,
  password: z.string().min(1, "Enter your password.").max(128),
});
export const ownerSummarySchema = z.object({
  installationId: z.uuid(),
  ownerId: z.string(),
  identifier: z.email(),
});

export function ownerReturnPath(value: unknown): "/connections" {
  if (value === undefined) {
    return "/connections";
  }
  if (value !== "/connections") {
    throw new Error("Choose a local dashboard page.");
  }
  return value;
}
