import {
  workspaceInvitationAcceptSchema,
  workspaceInvitationCreateSchema,
  workspaceInvitationIdSchema,
  workspaceInvitationPath,
} from "@patchbay/contracts";
import type { CollaborativeAuthentication } from "@patchbay/services";
import { OperationError } from "@patchbay/utils";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { assertCollaborativeMutation } from "../../runtime/collaborative-request";
import { result } from "./result";

function requireInvitations(
  auth: Pick<CollaborativeAuthentication, "invitations"> | null,
) {
  if (!auth) {
    throw new OperationError(
      "INVITATION_UNAVAILABLE",
      "This invitation is unavailable.",
    );
  }
  return auth.invitations;
}

export const inspect = createServerFn({ method: "GET" })
  .validator(workspaceInvitationIdSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      return (
        context.collaborativeAuth?.invitations.inspect(
          data,
          getRequest().headers,
        ) ?? null
      );
    });
  });

export const issue = createServerFn({ method: "POST" })
  .validator(workspaceInvitationCreateSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const { headers } = getRequest();
      assertCollaborativeMutation(headers, context.origin);
      const invitations = requireInvitations(context.collaborativeAuth);
      const { invitationId } = await invitations.issue(data, headers);
      return {
        url: new URL(workspaceInvitationPath(invitationId), context.origin)
          .href,
      };
    });
  });

export const accept = createServerFn({ method: "POST" })
  .validator(workspaceInvitationAcceptSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const { headers } = getRequest();
      assertCollaborativeMutation(headers, context.origin);
      const invitations = requireInvitations(context.collaborativeAuth);
      return invitations.accept(data, headers);
    });
  });
