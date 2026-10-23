import { z } from "zod";

export const installationStatusSchema = z.object({
  ready: z.literal(true),
  setup: z.literal("required"),
  installationId: z.uuid(),
  createdAt: z.iso.datetime(),
});

export type InstallationStatus = z.infer<typeof installationStatusSchema>;

export const failureSchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});
