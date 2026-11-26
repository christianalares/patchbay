import { z } from "zod";
import { memberConnectionGrantSaveSchema } from "./connection-grants.js";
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

const initialGrantDraftSchema = memberConnectionGrantSaveSchema.omit({
  memberId: true,
  revision: true,
});

export const workspaceInvitationGrantsSchema = z
  .array(initialGrantDraftSchema)
  .refine(
    (grants) =>
      new Set(grants.map(({ connectionId }) => connectionId)).size ===
      grants.length,
    "Each Connection can receive one initial grant.",
  )
  .refine((grants) => {
    return grants.every(({ mode, changes }) => {
      return changes.every(({ selected }) => mode === "selected" && selected);
    });
  }, "Choose individual tools only in Selected tools mode.");

const invitationRecipientSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email("Enter the recipient's email address.").max(254)),
  role: workspaceRoleSchema,
});

export const workspaceInvitationFormSchema = invitationRecipientSchema.extend({
  grants: z.array(initialGrantDraftSchema),
});

export const workspaceInvitationCreateSchema = invitationRecipientSchema.extend(
  {
    workspaceId: workspaceIdSchema.shape.id,
    grants: workspaceInvitationGrantsSchema.default([]),
  },
);

export const workspaceInvitationIdSchema = z.object({ invitationId: z.uuid() });

export const workspaceInvitationAcceptSchema =
  workspaceInvitationIdSchema.extend({
    consentId: z.uuid(),
  });

export function workspaceInvitationPath(invitationId: string) {
  return `/invitations/${invitationId}`;
}
