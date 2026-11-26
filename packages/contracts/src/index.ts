import { z } from "zod";

export const installationStatusSchema = z.object({
  ready: z.literal(true),
  setup: z.enum(["required", "complete"]),
  mode: z.literal("collaborative").optional(),
  installationId: z.uuid(),
  createdAt: z.iso.datetime(),
});

export type InstallationStatus = z.infer<typeof installationStatusSchema>;

export const failureSchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});

export * from "./access-groups.js";
export * from "./activity.js";
export * from "./backup.js";
export * from "./bots.js";
export * from "./catalog.js";
export * from "./collaborative-identity.js";
export * from "./connection-grants.js";
export * from "./connections.js";
export * from "./consumer.js";
export * from "./management.js";
export * from "./oauth-guidance.js";
export * from "./owner.js";
export * from "./restore.js";
export * from "./slack-login.js";
export * from "./slack-session.js";
export * from "./tool-policies.js";
export * from "./tools.js";
export * from "./upstream-oauth.js";
export * from "./workspace-invitations.js";
export * from "./workspaces.js";
