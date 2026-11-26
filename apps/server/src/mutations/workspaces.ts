import type {
  workspaceCreateSchema,
  workspaceRenameSchema,
} from "@patchbay/contracts";
import { mutationOptions } from "@tanstack/react-query";
import type { z } from "zod";
import { clearDeniedWorkspaceQueries } from "../lib/protected-cache";
import { RequestResultError, unwrapRequestResult } from "../lib/request-result";
import { queryOptions } from "../queries";
import { serverFns } from "../server-fns";

const headers = { "X-Patchbay-Request": "1" };

export function create(personalId: string) {
  return mutationOptions({
    mutationFn: async (input: z.input<typeof workspaceCreateSchema>) => {
      const result = await serverFns.workspaces.create({
        data: input,
        headers,
      });
      return unwrapRequestResult(result);
    },
    onSuccess: (_data, _input, _result, context) => {
      return context.client.invalidateQueries(
        queryOptions.workspaces.list(personalId),
      );
    },
  });
}

export function rename(personalId: string) {
  return mutationOptions({
    mutationFn: async (input: z.input<typeof workspaceRenameSchema>) => {
      const result = await serverFns.workspaces.rename({
        data: input,
        headers,
      });
      return unwrapRequestResult(result);
    },
    onSuccess: (_workspace, _input, _result, context) => {
      return context.client.invalidateQueries(
        queryOptions.workspaces.list(personalId),
      );
    },
    onError: (error, input, _result, context) => {
      if (
        error instanceof RequestResultError &&
        error.code === "WORKSPACE_UNAVAILABLE"
      ) {
        clearDeniedWorkspaceQueries(context.client, personalId, input.id);
      }
    },
  });
}
