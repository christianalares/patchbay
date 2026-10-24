import type {
  connectionEditSchema,
  connectionIdSchema,
  connectionRemoveSchema,
  connectionSettingsSchema,
  upstreamOAuthConfigureSchema,
} from "@patchbay/contracts";
import {
  failureSchema,
  openapiImportReceiptSchema,
  type openapiImportSchema,
} from "@patchbay/contracts";
import { tryCatch } from "@patchbay/utils";
import {
  type MutationFunctionContext,
  mutationOptions,
} from "@tanstack/react-query";
import { OwnerRequestError, unwrapOwnerResult } from "../lib/owner-client";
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

// Raw document intake has its own 4 MiB HTTP boundary; ordinary Start mutations stay at 16 KiB.
export function importOpenapi() {
  return mutationOptions({
    ...mutationDefaults,
    mutationFn: async (input: typeof openapiImportSchema._input) => {
      const response = await fetch(
        `/api/management/v1/connections/${encodeURIComponent(input.id)}/openapi?revision=${input.revision}`,
        {
          method: "PUT",
          headers: { ...requestHeaders, "Content-Type": "application/json" },
          body: input.document,
        },
      );
      const [parseError, body] = await tryCatch(
        (): Promise<unknown> => response.json(),
      );
      const failure = failureSchema.safeParse(body);
      if (!response.ok || parseError) {
        throw new OwnerRequestError(
          failure.success ? failure.data.error.code : "OPERATION_FAILED",
          failure.success
            ? failure.data.error.message
            : "Import could not be confirmed. Inspect the Connection before retrying.",
        );
      }
      const parsed = openapiImportReceiptSchema.safeParse(body);
      if (!parsed.success) {
        throw new OwnerRequestError(
          "OPERATION_FAILED",
          "Import could not be confirmed. Inspect the Connection before retrying.",
        );
      }
      return parsed.data;
    },
  });
}

export function configureOAuth() {
  return mutationOptions({
    ...mutationDefaults,
    mutationFn: (input: typeof upstreamOAuthConfigureSchema._input) => {
      return connectionResult(() =>
        serverFns.connections.configureOAuth({
          data: input,
          headers: requestHeaders,
        }),
      );
    },
  });
}
