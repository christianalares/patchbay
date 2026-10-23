import { z } from "zod";

export const toolPolicyInventorySchema = z.strictObject({
  id: z.uuid(),
  connectionId: z.uuid(),
});
export const toolPolicyRulesSchema = z.strictObject({
  selected: z.boolean(),
  blocked: z.boolean(),
});
export const toolPolicyWriteSchema = toolPolicyInventorySchema
  .extend({
    toolId: z.uuid(),
    revision: z.int().positive(),
    definitionFingerprint: z
      .string()
      .regex(/^sha256:[a-f0-9]{64}$/)
      .nullable(),
    observationRevision: z.int().positive(),
    selected: toolPolicyRulesSchema.shape.selected.optional(),
    blocked: toolPolicyRulesSchema.shape.blocked.optional(),
  })
  .refine(
    (value) => value.selected !== undefined || value.blocked !== undefined,
  );

export const toolClassificationWriteSchema = z.strictObject({
  connectionId: z.uuid(),
  toolId: z.uuid(),
  definitionFingerprint: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  observationRevision: z.int().positive(),
  classificationRevision: z.int().positive(),
  classification: z.enum(["unknown", "read-only", "mutating"]),
});
