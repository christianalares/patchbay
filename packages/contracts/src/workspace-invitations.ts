import { z } from "zod";
import { workspaceIdSchema } from "./workspaces.js";

const workspaceRoleSchema = z.enum(["member", "admin", "owner"]);
type WorkspaceRole = z.infer<typeof workspaceRoleSchema>;

export const workspaceRoleLabels = {
  owner: "Workspace Owner",
  admin: "Workspace Admin",
  member: "Workspace Member",
} satisfies Record<WorkspaceRole, string>;

export function assignableInvitationRoles(
  role: WorkspaceRole,
): WorkspaceRole[] {
  switch (role) {
    case "owner":
      return [...workspaceRoleSchema.options];
    case "admin":
      return ["member"];
    case "member":
      return [];
  }
}

export const workspaceInvitationFormSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email("Enter the recipient's email address.").max(254)),
  role: workspaceRoleSchema,
});

export const workspaceInvitationCreateSchema =
  workspaceInvitationFormSchema.extend({
    workspaceId: workspaceIdSchema.shape.id,
  });

export const workspaceInvitationIdSchema = z.object({ invitationId: z.uuid() });

export const workspaceInvitationAcceptSchema =
  workspaceInvitationIdSchema.extend({
    consentId: z.uuid(),
  });

export function workspaceInvitationPath(invitationId: string) {
  return `/invitations/${invitationId}`;
}
