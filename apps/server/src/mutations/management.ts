import { mutationOptions } from "@tanstack/react-query";
import { unwrapOwnerResult } from "../lib/owner-client";
import { clearProtectedQueries } from "../lib/protected-cache";
import { queryOptions } from "../queries";
import { type inputValidators, serverFns } from "../server-fns";

const headers = { "X-Patchbay-Request": "1" };
export function create() {
  return mutationOptions({
    gcTime: 0,
    mutationFn: async (
      input: typeof inputValidators.management.create._input,
    ) => {
      const result = await serverFns.management.create({
        data: input,
        headers,
      });
      return unwrapOwnerResult(result);
    },
    onSuccess: async (_data, _input, _result, context) => {
      await context.client.invalidateQueries(queryOptions.management.list());
    },
  });
}
export function revoke() {
  return mutationOptions({
    gcTime: 0,
    mutationFn: async (
      input: typeof inputValidators.management.revoke._input,
    ) => {
      const result = await serverFns.management.revoke({
        data: input,
        headers,
      });
      return unwrapOwnerResult(result);
    },
    onSuccess: async (_data, _input, _result, context) => {
      await context.client.invalidateQueries(queryOptions.management.list());
    },
  });
}
export function changeOwner() {
  return mutationOptions({
    gcTime: 0,
    mutationFn: async (
      input: typeof inputValidators.management.changeOwner._input,
    ) => {
      const result = await serverFns.management.changeOwner({
        data: input,
        headers,
      });
      return unwrapOwnerResult(result);
    },
    onSuccess: (_data, _input, _result, context) => {
      clearProtectedQueries(context.client);
    },
  });
}
export function logoutAll() {
  return mutationOptions({
    gcTime: 0,
    mutationFn: async () => {
      const result = await serverFns.management.logoutAll({ headers });
      return unwrapOwnerResult(result);
    },
    onSuccess: (_data, _input, _result, context) => {
      clearProtectedQueries(context.client);
    },
  });
}
