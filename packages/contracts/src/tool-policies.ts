import { z } from "zod";
import { accessGroupGrantSchema } from "./access-groups.js";

export const toolPolicyInventorySchema = z.strictObject({
  id: z.uuid(),
  connectionId: z.uuid(),
});
export const toolPolicyRulesSchema = z.strictObject({
  selected: z.boolean(),
  blocked: z.boolean(),
});
const toolPolicyChangeFields = {
  toolId: z.uuid(),
  definitionFingerprint: z
    .string()
    .regex(/^sha256:[a-f0-9]{64}$/)
    .nullable(),
  observationRevision: z.int().positive(),
  selected: toolPolicyRulesSchema.shape.selected.optional(),
  blocked: toolPolicyRulesSchema.shape.blocked.optional(),
};
const hasRuleChange = (value: {
  selected?: boolean | undefined;
  blocked?: boolean | undefined;
}) => value.selected !== undefined || value.blocked !== undefined;

export const toolPolicyWriteSchema = toolPolicyInventorySchema
  .extend({ ...toolPolicyChangeFields, revision: z.int().positive() })
  .refine(hasRuleChange);

export const toolPolicySaveSchema = toolPolicyInventorySchema.extend({
  revision: z.int().positive(),
  mode: accessGroupGrantSchema.shape.mode,
  changes: z
    .array(z.strictObject(toolPolicyChangeFields).refine(hasRuleChange))
    .max(50)
    .refine(
      (changes) =>
        new Set(changes.map((change) => change.toolId)).size === changes.length,
      "Each tool may appear only once.",
    ),
});

export const toolClassificationWriteSchema = z.strictObject({
  connectionId: z.uuid(),
  toolId: z.uuid(),
  definitionFingerprint: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  observationRevision: z.int().positive(),
  classificationRevision: z.int().positive(),
  classification: z.enum(["unknown", "read-only", "mutating"]),
});
