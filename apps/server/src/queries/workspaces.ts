import { queryOptions as createQueryOptions } from "@tanstack/react-query";
import { RequestResultError, unwrapRequestResult } from "../lib/request-result";
import { serverFns } from "../server-fns";

export function scope(personalId: string) {
  return { queryKey: ["workspaces", personalId] as const };
}

export function list(personalId: string) {
  return createQueryOptions({
    queryKey: [...scope(personalId).queryKey, "list"],
    meta: { protected: true },
    retry: false,
    queryFn: async ({ signal }) => {
      const result = await serverFns.workspaces.list({ signal });
      const workspaces = unwrapRequestResult(result);
      if (workspaces.personal.id !== personalId) {
        throw new RequestResultError(
          "WORKSPACE_SESSION_CHANGED",
          "Your GitHub session changed. Open a Workspace to refresh the picker.",
        );
      }
      return workspaces;
    },
  });
}

export function inspect(personalId: string, id: string) {
  return createQueryOptions({
    queryKey: [...scope(personalId).queryKey, "inspect", id],
    meta: { protected: true },
    retry: false,
    queryFn: async ({ signal }) => {
      const result = await serverFns.workspaces.inspect({
        data: { id, personalId },
        signal,
      });
      return unwrapRequestResult(result);
    },
  });
}
