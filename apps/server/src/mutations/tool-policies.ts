import type {
  toolClassificationWriteSchema,
  toolPolicySaveSchema,
  toolPolicyWriteSchema,
} from "@patchbay/contracts";
import {
  type MutationFunctionContext,
  mutationOptions,
} from "@tanstack/react-query";
import { unwrapOwnerResult } from "../lib/owner-client";
import { queryOptions } from "../queries";
import { serverFns } from "../server-fns";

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
export function classify() {
  return mutationOptions({
    ...defaults,
    mutationFn: async (input: typeof toolClassificationWriteSchema._input) => {
      const result = await serverFns.toolPolicies.classify({
        data: input,
        headers: { "X-Patchbay-Request": "1" },
      });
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
