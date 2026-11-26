import type {
  toolClassificationWriteSchema,
  toolPolicySaveSchema,
  toolPolicyWriteSchema,
} from "@patchbay/contracts";
import {
  type MutationFunctionContext,
  mutationOptions,
} from "@tanstack/react-query";
import type { ConnectionWorkspace } from "../lib/connection-workspace";
import { unwrapOwnerResult } from "../lib/owner-client";
import { queryOptions } from "../queries";
import { serverFns } from "../server-fns";
import { connectionMutations } from "./connection-lifecycle";

const defaults = {
  gcTime: 0,
  onSuccess: async (
    _data: unknown,
    _input: unknown,
    _result: unknown,
    context: MutationFunctionContext,
  ) => {
    await context.client.invalidateQueries(
      queryOptions.toolPolicies.inventory(),
    );
    await context.client.invalidateQueries(queryOptions.accessGroups.list());
    await context.client.invalidateQueries(queryOptions.connections.list());
  },
};
export function write() {
  return mutationOptions({
    ...defaults,
    mutationFn: async (input: typeof toolPolicyWriteSchema._input) => {
      const result = await serverFns.toolPolicies.write({
        data: input,
        headers: { "X-Patchbay-Request": "1" },
      });
      return unwrapOwnerResult(result);
    },
  });
}
export function classify(scope?: ConnectionWorkspace) {
  return mutationOptions({
    ...(scope ? connectionMutations(scope) : defaults),
    mutationFn: async (input: typeof toolClassificationWriteSchema._input) => {
      const headers = { "X-Patchbay-Request": "1" };
      const result = scope
        ? await serverFns.toolPolicies.classifyWorkspace({
            data: { scope, input },
            headers,
          })
        : await serverFns.toolPolicies.classify({ data: input, headers });
      return unwrapOwnerResult(result);
    },
  });
}

export function save() {
  return mutationOptions({
    ...defaults,
    mutationFn: async (input: typeof toolPolicySaveSchema._input) => {
      const result = await serverFns.toolPolicies.save({
        data: input,
        headers: { "X-Patchbay-Request": "1" },
      });
      return unwrapOwnerResult(result);
    },
  });
}
