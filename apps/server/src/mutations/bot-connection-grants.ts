import {
  type MutationFunctionContext,
  mutationOptions,
} from "@tanstack/react-query";
import {
  type ConnectionWorkspace,
  workspaceConnectionMeta,
} from "../lib/connection-workspace";
import { unwrapRequestResult } from "../lib/request-result";
import { queryOptions } from "../queries";
import { type inputValidators, serverFns } from "../server-fns";

const headers = { "X-Patchbay-Request": "1" };

function refresh(scope: ConnectionWorkspace) {
  return (
    _data: unknown,
    { connectionId }: { connectionId: string },
    _result: unknown,
    context: MutationFunctionContext,
  ) =>
    context.client.invalidateQueries(
      queryOptions.botConnectionGrants.matrix(connectionId, scope),
    );
}

export function save(scope: ConnectionWorkspace) {
  return mutationOptions({
    gcTime: 0,
    meta: workspaceConnectionMeta(scope),
    mutationFn: async (
      input: typeof inputValidators.botConnectionGrants.save._input,
    ) => {
      const result = await serverFns.botConnectionGrants.save({
        data: { scope, input },
        headers,
      });
      return unwrapRequestResult(result);
    },
    onSuccess: refresh(scope),
  });
}

export function remove(scope: ConnectionWorkspace) {
  return mutationOptions({
    gcTime: 0,
    meta: workspaceConnectionMeta(scope),
    mutationFn: async (
      input: typeof inputValidators.botConnectionGrants.remove._input,
    ) => {
      const result = await serverFns.botConnectionGrants.remove({
        data: { scope, input },
        headers,
      });
      return unwrapRequestResult(result);
    },
    onSuccess: refresh(scope),
  });
}
