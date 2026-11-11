import { z } from "zod";
import {
  slackCliSelectionSchema,
  slackSessionSchema,
} from "./slack-session.js";

const challenge = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const sourceRevision = slackCliSelectionSchema.shape.sourceRevision;
export const slackLoginIdSchema = z.strictObject({ attemptId: z.uuid() });
export const slackLoginApproveSchema = slackLoginIdSchema.extend({
  challenge,
  name: slackCliSelectionSchema.shape.name.default("Slack"),
  id: slackCliSelectionSchema.shape.id,
  revision: slackCliSelectionSchema.shape.revision,
});
export const slackLoginSelectSchema = slackCliSelectionSchema.extend({
  attemptId: z.uuid(),
});
export const slackLoginProfileSchema = slackSessionSchema
  .pick({ workspaceUrl: true, teamId: true, userId: true })
  .extend({
    profile: slackCliSelectionSchema.shape.profile,
    name: slackCliSelectionSchema.shape.name,
  });
const localProof = { attemptId: z.uuid(), proof: challenge };
export const slackLoginClientSchema = z.discriminatedUnion("action", [
  z.strictObject({ ...localProof, action: z.literal("poll") }),
  z.strictObject({ ...localProof, action: z.literal("fail") }),
  z.strictObject({
    ...localProof,
    action: z.literal("profiles"),
    sourceRevision,
    profiles: z.array(slackLoginProfileSchema).min(1).max(20),
  }),
  z.strictObject({
    ...localProof,
    action: z.literal("complete"),
    session: slackSessionSchema,
  }),
]);
export const slackLoginStatusSchema = z.object({
  attemptId: z.uuid(),
  state: z.enum([
    "pending",
    "signing-in",
    "select-workspace",
    "selected",
    "completing",
    "connected",
    "failed",
    "cancelled",
  ]),
  expiresAt: z.number().optional(),
  name: z.string().optional(),
  id: z.uuid().optional(),
  revision: z.number().optional(),
  sourceRevision: sourceRevision.optional(),
  profiles: z.array(slackLoginProfileSchema).default([]),
  selection: slackCliSelectionSchema.optional(),
  connectionId: z.uuid().optional(),
});
