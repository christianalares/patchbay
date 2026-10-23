import type {
  connectionEditSchema,
  connectionIdSchema,
  connectionRemoveSchema,
  connectionSettingsSchema,
} from "@patchbay/contracts";
import {
  type MutationFunctionContext,
  mutationOptions,
} from "@tanstack/react-query";
import { unwrapOwnerResult } from "../lib/owner-client";
import { queryOptions } from "../queries";
import { serverFns } from "../server-fns";

const requestHeaders = {
  "X-Patchbay-Request": "1",
};

const mutationDefaults = {
  gcTime: 0,
  onSuccess: async (
    _data: unknown,
    _input: unknown,
    _result: unknown,
    context: MutationFunctionContext,
  ) => {
    await context.client.invalidateQueries(queryOptions.connections.list());
    await context.client.invalidateQueries(
      queryOptions.toolPolicies.inventory(),
    );
  },
};

async function connectionResult<T>(
  request: () => Promise<Parameters<typeof unwrapOwnerResult<T>>[0]>,
) {
  const result = await request();
  return unwrapOwnerResult(result);
}

export function create() {
  return mutationOptions({
    ...mutationDefaults,
    mutationFn: (input: typeof connectionSettingsSchema._input) => {
      return connectionResult(() => {
        return serverFns.connections.create({
          data: input,
          headers: requestHeaders,
        });
      });
    },
  });
}

export function edit() {
  return mutationOptions({
    ...mutationDefaults,
    mutationFn: (input: typeof connectionEditSchema._input) => {
      return connectionResult(() => {
        return serverFns.connections.edit({
          data: input,
          headers: requestHeaders,
        });
      });
    },
  });
}

export function probe() {
  return mutationOptions({
    ...mutationDefaults,
    mutationFn: (input: typeof connectionIdSchema._input) => {
      return connectionResult(() => {
        return serverFns.connections.probe({
          data: input,
          headers: requestHeaders,
        });
      });
    },
  });
}

export function remove() {
  return mutationOptions({
    ...mutationDefaults,
    onSuccess: async (data, input, result, context) => {
      await mutationDefaults.onSuccess(data, input, result, context);
      await context.client.invalidateQueries(queryOptions.accessGroups.list());
    },
    mutationFn: (input: typeof connectionRemoveSchema._input) => {
      return connectionResult(() => {
        return serverFns.connections.remove({
          data: input,
          headers: requestHeaders,
        });
      });
    },
  });
}
