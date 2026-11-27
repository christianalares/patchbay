import type {
  connectionConsolidateSchema,
  connectionEditSchema,
  connectionIdSchema,
  connectionRemoveSchema,
  connectionScopeAddSchema,
  connectionScopeRemoveSchema,
  connectionScopeReplaceSchema,
  connectionSettingsSchema,
  restoreWorkspaceConnectionReviewSchema,
  slackAppRegistrationWriteSchema,
  slackCliSelectionSchema,
  upstreamOAuthConfigureSchema,
} from "@patchbay/contracts";
import {
  failureSchema,
  openapiImportReceiptSchema,
  type openapiImportSchema,
} from "@patchbay/contracts";
import { tryCatch } from "@patchbay/utils";
import { mutationOptions } from "@tanstack/react-query";
import type { ConnectionWorkspace } from "../lib/connection-workspace";
import { OwnerRequestError, unwrapOwnerResult } from "../lib/owner-client";
import { queryOptions } from "../queries";
import { serverFns } from "../server-fns";
import {
  connectionMutationDefaults,
  connectionMutations,
} from "./connection-lifecycle";

const requestHeaders = {
  "X-Patchbay-Request": "1",
};
export function connectSlack() {
  return mutationOptions({
    ...connectionMutationDefaults,
    mutationFn: (input: typeof slackCliSelectionSchema._input) => {
      return connectionResult(() =>
        serverFns.connections.connectSlack({
          data: input,
          headers: requestHeaders,
        }),
      );
    },
  });
}

async function connectionResult<T>(
  request: () => Promise<Parameters<typeof unwrapOwnerResult<T>>[0]>,
) {
  const result = await request();
  return unwrapOwnerResult(result);
}

export function create(scope?: ConnectionWorkspace) {
  return mutationOptions({
    ...connectionMutations(scope),
    mutationFn: (input: typeof connectionSettingsSchema._input) => {
      return connectionResult(() => {
        return serverFns.connections.create({
          data: { scope, input },
          headers: requestHeaders,
        });
      });
    },
  });
}

export function edit(scope?: ConnectionWorkspace) {
  return mutationOptions({
    ...connectionMutations(scope),
    mutationFn: (input: typeof connectionEditSchema._input) => {
      return connectionResult(() => {
        return serverFns.connections.edit({
          data: { scope, input },
          headers: requestHeaders,
        });
      });
    },
  });
}
export function confirmRestoreReview(scope: ConnectionWorkspace) {
  return mutationOptions({
    ...connectionMutations(scope),
    mutationFn: (
      input: typeof restoreWorkspaceConnectionReviewSchema._input,
    ) => {
      return connectionResult(() =>
        serverFns.connections.confirmRestoreReview({
          data: { scope, input },
          headers: requestHeaders,
        }),
      );
    },
  });
}

export function probe(scope?: ConnectionWorkspace) {
  return mutationOptions({
    ...connectionMutations(scope),
    mutationFn: (input: typeof connectionIdSchema._input) => {
      return connectionResult(() => {
        return serverFns.connections.probe({
          data: { scope, input },
          headers: requestHeaders,
        });
      });
    },
  });
}

export function remove(scope?: ConnectionWorkspace) {
  return mutationOptions({
    ...connectionMutations(scope),
    onSuccess: async (data, input, result, context) => {
      await connectionMutations(scope).onSuccess(data, input, result, context);
      if (!scope) {
        await context.client.invalidateQueries(
          queryOptions.accessGroups.list(),
        );
      }
    },
    mutationFn: (input: typeof connectionRemoveSchema._input) => {
      return connectionResult(() => {
        return serverFns.connections.remove({
          data: { scope, input },
          headers: requestHeaders,
        });
      });
    },
  });
}

// Raw document intake has its own 4 MiB HTTP boundary; ordinary Start mutations stay at 16 KiB.
export function importOpenapi() {
  return mutationOptions({
    ...connectionMutationDefaults,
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

export function configureOAuth(scope?: ConnectionWorkspace) {
  return mutationOptions({
    ...connectionMutations(scope),
    mutationFn: (input: typeof upstreamOAuthConfigureSchema._input) => {
      return connectionResult(() => {
        return serverFns.connections.configureOAuth({
          data: { scope, input },
          headers: requestHeaders,
        });
      });
    },
  });
}

export function addScope() {
  return mutationOptions({
    ...connectionMutationDefaults,
    mutationFn: (input: typeof connectionScopeAddSchema._input) => {
      return connectionResult(() =>
        serverFns.connections.addScope({
          data: input,
          headers: requestHeaders,
        }),
      );
    },
  });
}

export function removeScope() {
  return mutationOptions({
    ...connectionMutationDefaults,
    mutationFn: (input: typeof connectionScopeRemoveSchema._input) => {
      return connectionResult(() =>
        serverFns.connections.removeScope({
          data: input,
          headers: requestHeaders,
        }),
      );
    },
  });
}

export function replaceScope(scope?: ConnectionWorkspace) {
  return mutationOptions({
    ...connectionMutations(scope),
    mutationFn: (input: typeof connectionScopeReplaceSchema._input) => {
      return connectionResult(() =>
        serverFns.connections.replaceScope({
          data: { scope, input },
          headers: requestHeaders,
        }),
      );
    },
  });
}

export function consolidate() {
  return mutationOptions({
    ...connectionMutationDefaults,
    mutationFn: (input: typeof connectionConsolidateSchema._input) => {
      return connectionResult(() =>
        serverFns.connections.consolidate({
          data: input,
          headers: requestHeaders,
        }),
      );
    },
  });
}

export function saveSlackApp() {
  return mutationOptions({
    ...connectionMutationDefaults,
    mutationFn: (input: typeof slackAppRegistrationWriteSchema._input) => {
      return connectionResult(() =>
        serverFns.connections.saveSlackApp({
          data: input,
          headers: requestHeaders,
        }),
      );
    },
  });
}
