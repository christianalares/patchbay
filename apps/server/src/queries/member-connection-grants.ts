import { queryOptions } from "@tanstack/react-query";
import {
  type ConnectionWorkspace,
  connectionQueryKey,
  workspaceConnectionMeta,
} from "../lib/connection-workspace";
import { unwrapRequestResult } from "../lib/request-result";
import { serverFns } from "../server-fns";

export function matrix(connectionId: string, scope: ConnectionWorkspace) {
  return queryOptions({
    queryKey: [...connectionQueryKey(scope), connectionId, "access"],
    meta: { protected: true, ...workspaceConnectionMeta(scope) },
    retry: false,
    queryFn: async ({ signal }) => {
      const result = await serverFns.memberConnectionGrants.matrix({
        data: { scope, input: { connectionId } },
        signal,
      });
      return unwrapRequestResult(result);
    },
  });
}
