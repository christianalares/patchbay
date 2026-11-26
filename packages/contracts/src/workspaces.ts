import { z } from "zod";

export const personalWorkspaceName = "Personal Workspace";

export const workspaceIdSchema = z.object({ id: z.uuid() });

export const workspaceCreateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter a Workspace name.")
    .max(100, "Use 100 characters or fewer."),
});

export const workspaceRenameSchema = workspaceCreateSchema.extend(
  workspaceIdSchema.shape,
);
