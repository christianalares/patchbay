import { z } from "zod";
import { slackLoginApproveSchema } from "./slack-login.js";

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

export function ownerReturnPath(
  value: unknown,
): "/connections" | `/connections/slack-login?${string}` {
  if (value === undefined) {
    return "/connections";
  }
  if (value === "/connections") {
    return value;
  }
  if (
    typeof value === "string" &&
    value.startsWith("/connections/slack-login?") &&
    value.length <= 512
  ) {
    const url = new URL(value, "https://patchbay.invalid");
    const input = Object.fromEntries(url.searchParams);
    const parsed = slackLoginApproveSchema
      .pick({ attemptId: true, challenge: true, id: true })
      .safeParse(input);
    if (
      !url.hash &&
      url.pathname === "/connections/slack-login" &&
      parsed.success &&
      [...url.searchParams.keys()].every(
        (key) => url.searchParams.getAll(key).length === 1,
      )
    ) {
      return `/connections/slack-login?${url.searchParams.toString()}`;
    }
  }
  throw new Error("Choose a local dashboard page.");
}
