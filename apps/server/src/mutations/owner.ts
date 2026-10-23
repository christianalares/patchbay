import { tryCatch } from "@patchbay/utils";
import { mutationOptions as createMutationOptions } from "@tanstack/react-query";
import {
  authError,
  OwnerRequestError,
  ownerAuthClient,
  unwrapOwnerResult,
} from "../lib/owner-client";
import { queryOptions } from "../queries";
import { type inputValidators, serverFns } from "../server-fns";

export function setup() {
  return createMutationOptions({
    gcTime: 0,
    mutationFn: async (input: typeof inputValidators.owner.setup._input) => {
      const result = await serverFns.owner.setup({
        data: input,
        headers: { "X-Patchbay-Request": "1" },
      });
      return unwrapOwnerResult(result);
    },
    onSuccess: async (_data, _input, _result, context) => {
      await context.client.invalidateQueries(
        queryOptions.installation.status(),
      );
    },
  });
}
export function login() {
  return createMutationOptions({
    gcTime: 0,
    mutationFn: async (input: typeof inputValidators.owner.login._input) => {
      const result = await ownerAuthClient.signIn.email(input);
      if (result.error) {
        throw authError(result.error);
      }
    },
    onSuccess: async (_data, _input, _result, context) => {
      await context.client.invalidateQueries(queryOptions.owner.current());
    },
  });
}
export function logout() {
  return createMutationOptions({
    mutationFn: async () => {
      const [error, result] = await tryCatch(() => ownerAuthClient.signOut());
      if (error) {
        throw new OwnerRequestError(
          "AUTH_UNAVAILABLE",
          "Sign-out could not be confirmed. Try again.",
        );
      }
      if (result.error) {
        const failure = authError(result.error);
        if (failure.code === "UNAUTHORIZED") {
          throw failure;
        }
        throw new OwnerRequestError(
          "AUTH_UNAVAILABLE",
          "Sign-out could not be confirmed. Try again.",
        );
      }
    },
    onSuccess: (_data, _input, _result, context) => {
      context.client.removeQueries({
        predicate: (query) => query.meta?.protected === true,
      });
    },
  });
}
