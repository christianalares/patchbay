import {
  githubAuthorizationSchema,
  type workspaceInvitationAcceptSchema,
  type workspaceInvitationCreateSchema,
  type workspaceInvitationIdSchema,
} from "@patchbay/contracts";
import { mutationOptions } from "@tanstack/react-query";
import type { z } from "zod";
import { postIdentity } from "../lib/identity-request";
import { unwrapRequestResult } from "../lib/request-result";
import { serverFns } from "../server-fns";

const headers = { "X-Patchbay-Request": "1" };

export function issue() {
  return mutationOptions({
    mutationFn: async (
      data: z.input<typeof workspaceInvitationCreateSchema>,
    ) => {
      const result = await serverFns.invitations.issue({ data, headers });
      return unwrapRequestResult(result);
    },
  });
}

export function signIn() {
  return mutationOptions({
    mutationFn: async (input: z.input<typeof workspaceInvitationIdSchema>) => {
      const body = await postIdentity("invitation", input);
      return githubAuthorizationSchema.parse(body);
    },
  });
}

export function accept() {
  return mutationOptions({
    mutationFn: async (
      data: z.input<typeof workspaceInvitationAcceptSchema>,
    ) => {
      const result = await serverFns.invitations.accept({ data, headers });
      return unwrapRequestResult(result);
    },
  });
}
