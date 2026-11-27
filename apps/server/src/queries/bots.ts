import { queryOptions } from "@tanstack/react-query";
import {
  type ConnectionWorkspace,
  workspaceConnectionMeta,
} from "../lib/connection-workspace";
import { unwrapRequestResult } from "../lib/request-result";
import { serverFns } from "../server-fns";

export function list(scope: ConnectionWorkspace) {
  return queryOptions({
    queryKey: ["workspaces", scope.personalId, "bots", scope.workspaceId],
    meta: { protected: true, ...workspaceConnectionMeta(scope) },
    retry: false,
    queryFn: async ({ signal }) => {
      const result = await serverFns.bots.list({
        data: { scope, input: {} },
        signal,
      });
      return unwrapRequestResult(result);
    },
  });
}

export function inspect(botId: string, scope: ConnectionWorkspace) {
  return queryOptions({
    queryKey: [...list(scope).queryKey, botId],
    meta: { protected: true, ...workspaceConnectionMeta(scope) },
    retry: false,
    queryFn: async ({ signal }) => {
      const result = await serverFns.bots.inspect({
        data: { scope, input: { botId } },
        signal,
      });
      return unwrapRequestResult(result);
    },
  });
}
