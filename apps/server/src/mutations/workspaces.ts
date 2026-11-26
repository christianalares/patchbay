import type {
  workspaceCreateSchema,
  workspaceRenameSchema,
} from "@patchbay/contracts";
import { mutationOptions } from "@tanstack/react-query";
import type { z } from "zod";
import { RequestResultError, unwrapRequestResult } from "../lib/request-result";
import { queryOptions } from "../queries";
import { serverFns } from "../server-fns";

const headers = { "X-Patchbay-Request": "1" };

export function create() {
  return mutationOptions({
    mutationFn: async (input: z.input<typeof workspaceCreateSchema>) => {
      const result = await serverFns.workspaces.create({
        data: input,
        headers,
      });
      return unwrapRequestResult(result);
    },
    onSuccess: (_data, _input, _result, context) => {
      return context.client.invalidateQueries(queryOptions.workspaces.list());
    },
  });
}

export function rename() {
  return mutationOptions({
    mutationFn: async (input: z.input<typeof workspaceRenameSchema>) => {
      const result = await serverFns.workspaces.rename({
        data: input,
        headers,
      });
      return unwrapRequestResult(result);
    },
    onSuccess: (_workspace, _input, _result, context) => {
      return context.client.invalidateQueries(queryOptions.workspaces.list());
    },
    onError: (error, input, _result, context) => {
      if (
        error instanceof RequestResultError &&
        error.code === "WORKSPACE_UNAVAILABLE"
      ) {
        context.client.removeQueries(queryOptions.workspaces.inspect(input.id));
        return context.client.resetQueries(queryOptions.workspaces.list());
      }
    },
  });
}
