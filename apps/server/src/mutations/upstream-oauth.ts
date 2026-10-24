import {
  upstreamOAuthCancelReceiptSchema,
  type upstreamOAuthCancelSchema,
  upstreamOAuthConfirmReceiptSchema,
  type upstreamOAuthConfirmSchema,
  upstreamOAuthDisconnectReceiptSchema,
  upstreamOAuthStartReceiptSchema,
  type upstreamOAuthStartSchema,
} from "@patchbay/contracts";
import { mutationOptions } from "@tanstack/react-query";
import { upstreamOAuthRequest } from "../lib/upstream-oauth-client";
import { queryOptions } from "../queries";

const defaults = {
  gcTime: 0,
  onSuccess: async (
    _data: unknown,
    _input: unknown,
    _result: unknown,
    context: import("@tanstack/react-query").MutationFunctionContext,
  ) => {
    await context.client.invalidateQueries(queryOptions.connections.list());
    await context.client.invalidateQueries(
      queryOptions.toolPolicies.inventory(),
    );
  },
};
export function start() {
  return mutationOptions({
    ...defaults,
    mutationFn: ({ id, ...input }: typeof upstreamOAuthStartSchema._input) => {
      return upstreamOAuthRequest(
        id,
        "/start",
        upstreamOAuthStartReceiptSchema,
        input,
      );
    },
  });
}
export function confirm() {
  return mutationOptions({
    ...defaults,
    mutationFn: ({
      id,
      ...input
    }: typeof upstreamOAuthConfirmSchema._input) => {
      return upstreamOAuthRequest(
        id,
        "/confirm",
        upstreamOAuthConfirmReceiptSchema,
        input,
      );
    },
  });
}
export function cancel() {
  return mutationOptions({
    ...defaults,
    mutationFn: ({ id, ...input }: typeof upstreamOAuthCancelSchema._input) => {
      return upstreamOAuthRequest(
        id,
        "/cancel",
        upstreamOAuthCancelReceiptSchema,
        input,
      );
    },
  });
}
export function disconnect() {
  return mutationOptions({
    ...defaults,
    mutationFn: ({ id, ...input }: typeof upstreamOAuthStartSchema._input) => {
      return upstreamOAuthRequest(
        id,
        "/disconnect",
        upstreamOAuthDisconnectReceiptSchema,
        input,
      );
    },
  });
}
