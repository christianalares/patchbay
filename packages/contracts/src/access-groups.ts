import { z } from "zod";

export const accessModeSchema = z.enum(["all", "selected", "read-only"]);

export const accessGroupCreateSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
});

export const accessGroupIdSchema = z.strictObject({ id: z.uuid() });

export const accessGroupWriteSchema = accessGroupIdSchema.extend({
  revision: z.int().positive(),
});

export const accessGroupRenameSchema = accessGroupWriteSchema.extend(
  accessGroupCreateSchema.shape,
);

export const accessGroupGrantRemoveSchema = accessGroupWriteSchema.extend({
  connectionId: z.uuid(),
});

export const accessGroupGrantSchema = accessGroupGrantRemoveSchema.extend({
  mode: accessModeSchema,
});
