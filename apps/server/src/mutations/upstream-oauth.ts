import {
  upstreamOAuthCancelReceiptSchema,
  type upstreamOAuthCancelSchema,
  upstreamOAuthConfirmReceiptSchema,
  type upstreamOAuthConfirmSchema,
  upstreamOAuthDisconnectReceiptSchema,
  type upstreamOAuthGuidanceInputSchema,
  upstreamOAuthGuidanceReceiptSchema,
  upstreamOAuthStartReceiptSchema,
  type upstreamOAuthStartSchema,
} from "@patchbay/contracts";
import { mutationOptions } from "@tanstack/react-query";
import { upstreamOAuthRequest } from "../lib/upstream-oauth-client";
import { connectionMutationDefaults } from "./connection-lifecycle";

export function start() {
  return mutationOptions({
    ...connectionMutationDefaults,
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
    ...connectionMutationDefaults,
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
    ...connectionMutationDefaults,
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
    ...connectionMutationDefaults,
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

export function guidance() {
  return mutationOptions({
    gcTime: 0,
    mutationFn: ({
      id,
      ...input
    }: typeof upstreamOAuthGuidanceInputSchema._input) => {
      return upstreamOAuthRequest(
        id,
        "/guidance",
        upstreamOAuthGuidanceReceiptSchema,
        input,
      );
    },
  });
}
