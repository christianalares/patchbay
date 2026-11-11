import type {
  accessGroupCreateSchema,
  accessGroupGrantRemoveSchema,
  accessGroupGrantSchema,
  accessGroupRenameSchema,
  accessGroupResetSchema,
  accessGroupWriteSchema,
  clientAuthorizationRevokeSchema,
  enrollmentRevealSchema,
} from "@patchbay/contracts";
import { tryCatch } from "@patchbay/utils";
import {
  type MutationFunctionContext,
  mutationOptions,
} from "@tanstack/react-query";
import { unwrapOwnerResult } from "../lib/owner-client";
import { queryOptions } from "../queries";
import { serverFns } from "../server-fns";

const headers = { "X-Patchbay-Request": "1" };
const defaults = {
  gcTime: 0,
  onSuccess: async (
    _data: unknown,
    _input: unknown,
    _result: unknown,
    context: MutationFunctionContext,
  ) => {
    await context.client.invalidateQueries(queryOptions.accessGroups.list());
    await context.client.invalidateQueries(
      queryOptions.toolPolicies.inventory(),
    );
  },
};

export function create() {
  return mutationOptions({
    ...defaults,
    mutationFn: async (input: typeof accessGroupCreateSchema._input) => {
      const result = await serverFns.accessGroups.create({
        data: input,
        headers,
      });
      return unwrapOwnerResult(result);
    },
  });
}
export function rename() {
  return mutationOptions({
    ...defaults,
    mutationFn: async (input: typeof accessGroupRenameSchema._input) => {
      const result = await serverFns.accessGroups.rename({
        data: input,
        headers,
      });
      return unwrapOwnerResult(result);
    },
  });
}
export function remove() {
  return mutationOptions({
    ...defaults,
    mutationFn: async (input: typeof accessGroupWriteSchema._input) => {
      const result = await serverFns.accessGroups.remove({
        data: input,
        headers,
      });
      return unwrapOwnerResult(result);
    },
  });
}
export function grant() {
  return mutationOptions({
    ...defaults,
    mutationFn: async (input: typeof accessGroupGrantSchema._input) => {
      const result = await serverFns.accessGroups.grant({
        data: input,
        headers,
      });
      return unwrapOwnerResult(result);
    },
  });
}
export function removeGrant() {
  return mutationOptions({
    ...defaults,
    mutationFn: async (input: typeof accessGroupGrantRemoveSchema._input) => {
      const result = await serverFns.accessGroups.removeGrant({
        data: input,
        headers,
      });
      return unwrapOwnerResult(result);
    },
  });
}

export function reveal() {
  return mutationOptions({
    gcTime: 0,
    mutationFn: async (input: typeof enrollmentRevealSchema._input) => {
      const result = await serverFns.accessGroups.reveal({
        data: input,
        headers,
      });
      return unwrapOwnerResult(result);
    },
  });
}
export function revokeAuthorization() {
  return mutationOptions({
    gcTime: 0,
    mutationFn: async (
      input: typeof clientAuthorizationRevokeSchema._input,
    ) => {
      const result = await serverFns.accessGroups.revokeAuthorization({
        data: input,
        headers,
      });
      return unwrapOwnerResult(result);
    },
    onSuccess: async (_data, input, _result, context) => {
      await context.client.invalidateQueries(
        queryOptions.accessGroups.authorizations(input.id),
      );
    },
  });
}

export function resetAccess() {
  return mutationOptions({
    gcTime: 0,
    retry: false,
    mutationFn: async (input: typeof accessGroupResetSchema._input) => {
      const [error, result] = await tryCatch(() =>
        serverFns.accessGroups.resetAccess({ data: input, headers }),
      );
      if (error) {
        throw new Error(
          "Reset outcome is unconfirmed. Do not reset again. Dismiss this dialog and reveal the current Enrollment Password with current-password proof.",
        );
      }
      return unwrapOwnerResult(result);
    },
    onSuccess: async (_data, input, _result, context) => {
      await context.client.invalidateQueries(
        queryOptions.accessGroups.inspect(input.id),
      );
      await context.client.invalidateQueries(queryOptions.accessGroups.list());
      await context.client.invalidateQueries(
        queryOptions.accessGroups.authorizations(input.id),
      );
    },
  });
}
