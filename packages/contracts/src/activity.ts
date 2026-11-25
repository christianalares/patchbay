import { z } from "zod";

export const activityOutcomeSchema = z.enum([
  "success",
  "denied",
  "tool-error",
  "provider-error",
  "cancelled",
  "timed-out",
  "unknown-after-dispatch",
]);
export const activityClientMetadataSchema = z.object({
  clientIpAddress: z.union([z.ipv4(), z.ipv6()]).nullable().default(null),
  clientUserAgent: z.string().max(1024).nullable().default(null),
});
const authorizationIdSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/);
export const activityListSchema = z
  .strictObject({
    groupId: z.uuid().optional(),
    authorizationId: authorizationIdSchema.optional(),
    connectionId: z.uuid().optional(),
    toolId: z.uuid().optional(),
    correlationId: z.uuid().optional(),
    outcome: activityOutcomeSchema.optional(),
    from: z.iso.datetime().optional(),
    to: z.iso.datetime().optional(),
    limit: z
      .union([
        z.number(),
        z
          .string()
          .regex(/^[1-9]\d{0,2}$/)
          .transform(Number),
      ])
      .pipe(z.number().int().min(1).max(100))
      .default(50),
    cursor: z.string().min(1).max(2048).optional(),
  })
  .refine(
    (input) => {
      return (
        !input.from ||
        !input.to ||
        Date.parse(input.from) <= Date.parse(input.to)
      );
    },
    {
      message: "Use a start time at or before the end time.",
    },
  );
export const activityItemSchema = z.strictObject({
  ...activityClientMetadataSchema.shape,
  id: z.uuid(),
  startedAt: z.number().int(),
  groupId: z.uuid(),
  authorizationId: authorizationIdSchema,
  groupName: z.string().nullable(),
  clientLabel: z.string().nullable(),
  connectionId: z.uuid().nullable(),
  connectionName: z.string().nullable(),
  toolId: z.uuid().nullable(),
  toolName: z.string().nullable(),
  outcome: activityOutcomeSchema,
  code: z.string().nullable(),
  durationMs: z.number().int().nonnegative(),
  mayHaveExecuted: z.boolean(),
});
export const activityPageSchema = z.strictObject({
  items: z.array(activityItemSchema).max(100),
  nextCursor: z.string().max(2048).optional(),
});

export const activityFilterFormSchema = z
  .strictObject({
    groupId: z.string(),
    authorizationId: z.string(),
    connectionId: z.string(),
    toolId: z.string(),
    correlationId: z.string(),
    outcome: z.string(),
    from: z.string(),
    to: z.string(),
  })
  .transform((input, context) => {
    const parsed = activityListSchema.safeParse(
      Object.fromEntries(
        Object.entries(input).filter(([, value]) => value !== ""),
      ),
    );
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        context.addIssue({
          code: "custom",
          path: issue.path,
          message: issue.message,
        });
      }
      return z.NEVER;
    }
    return parsed.data;
  });
