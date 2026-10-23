import type {
  connectionEditSchema,
  connectionIdSchema,
  connectionRemoveSchema,
  connectionSettingsSchema,
} from "@patchbay/contracts";
import { mutationOptions } from "@tanstack/react-query";
import { unwrapOwnerResult } from "../lib/owner-client";
import { queryOptions } from "../queries";
import { serverFns } from "../server-fns";

export function create() {
  return mutationOptions({
    gcTime: 0,
    mutationFn: async (input: typeof connectionSettingsSchema._input) => {
      const result = await serverFns.connections.create({
        data: input,
        headers: { "X-Patchbay-Request": "1" },
      });
      return unwrapOwnerResult(result);
    },
    onSuccess: async (_data, _input, _result, context) => {
      await context.client.invalidateQueries(queryOptions.connections.list());
    },
  });
}
export function edit() {
  return mutationOptions({
    gcTime: 0,
    mutationFn: async (input: typeof connectionEditSchema._input) => {
      const result = await serverFns.connections.edit({
        data: input,
        headers: { "X-Patchbay-Request": "1" },
      });
      return unwrapOwnerResult(result);
    },
    onSuccess: async (_data, _input, _result, context) => {
      await context.client.invalidateQueries(queryOptions.connections.list());
    },
  });
}
export function probe() {
  return mutationOptions({
    gcTime: 0,
    mutationFn: async (input: typeof connectionIdSchema._input) => {
      const result = await serverFns.connections.probe({
        data: input,
        headers: { "X-Patchbay-Request": "1" },
      });
      return unwrapOwnerResult(result);
    },
    onSuccess: async (_data, _input, _result, context) => {
      await context.client.invalidateQueries(queryOptions.connections.list());
    },
  });
}
export function remove() {
  return mutationOptions({
    gcTime: 0,
    mutationFn: async (input: typeof connectionRemoveSchema._input) => {
      const result = await serverFns.connections.remove({
        data: input,
        headers: { "X-Patchbay-Request": "1" },
      });
      return unwrapOwnerResult(result);
    },
    onSuccess: async (_data, _input, _result, context) => {
      await context.client.invalidateQueries(queryOptions.connections.list());
    },
  });
}
