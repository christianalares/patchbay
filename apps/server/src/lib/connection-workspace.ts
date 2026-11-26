import { workspaceIdSchema } from "@patchbay/contracts";
import { z } from "zod";

export const connectionWorkspaceSchema = z.strictObject({
  workspaceId: workspaceIdSchema.shape.id,
  personalId: workspaceIdSchema.shape.id,
});

export type ConnectionWorkspace = z.infer<typeof connectionWorkspaceSchema>;

export function connectionQueryKey(scope?: ConnectionWorkspace) {
  return scope
    ? ([
        "workspaces",
        scope.personalId,
        "connections",
        scope.workspaceId,
      ] as const)
    : (["connections"] as const);
}
