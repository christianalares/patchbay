import { z } from "zod";
import { toolCallSchema } from "./tools.js";

export const accessModeSchema = z.enum(["all", "selected", "read-only"]);

export const connectionAccessMatrixSchema = z.strictObject({
  connectionId: z.uuid(),
});

export const memberConnectionGrantTargetSchema =
  connectionAccessMatrixSchema.extend({
    memberId: z.string().min(1).max(128),
    revision: z.uuid().nullable(),
  });

export const connectionGrantPolicySchema = connectionAccessMatrixSchema.extend({
  mode: accessModeSchema,
  changes: z
    .array(
      z.strictObject({
        toolId: z.uuid(),
        definitionFingerprint:
          toolCallSchema.shape.definitionFingerprint.nullable(),
        observationRevision: z.int().positive(),
        selected: z.boolean(),
      }),
    )
    .refine(
      (changes) =>
        new Set(changes.map((change) => change.toolId)).size === changes.length,
      "Each tool may appear only once.",
    ),
});

export const memberConnectionGrantSaveSchema =
  memberConnectionGrantTargetSchema.extend({
    ...connectionGrantPolicySchema.shape,
    changes: connectionGrantPolicySchema.shape.changes.max(50),
  });
