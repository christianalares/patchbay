import {
  type catalogCreateSchema,
  type catalogCreateWriteSchema,
  type catalogForkSchema,
  type catalogLocalWithdrawSchema,
  type catalogLocalWriteSchema,
  type catalogSourcePreviewSchema,
  type catalogSourceWriteSchema,
  failureSchema,
} from "@patchbay/contracts";
import { tryCatch } from "@patchbay/utils";
import { mutationOptions } from "@tanstack/react-query";
import {
  authError,
  OwnerRequestError,
  unwrapOwnerResult,
} from "../lib/owner-client";
import { queryOptions } from "../queries";
import { serverFns } from "../server-fns";

const headers = { "X-Patchbay-Request": "1" };
const defaults = {
  onSuccess: async (
    _data: unknown,
    _input: unknown,
    _result: unknown,
    context: { client: import("@tanstack/react-query").QueryClient },
  ) => {
    await Promise.all([
      context.client.invalidateQueries(queryOptions.catalog.browse()),
      context.client.invalidateQueries(queryOptions.connections.list()),
    ]);
  },
};
export function refresh() {
  return mutationOptions({
    ...defaults,
    mutationFn: async () => {
      const result = await serverFns.catalog.refresh({ headers });
      return unwrapOwnerResult(result);
    },
  });
}
export function sourcePreview() {
  return mutationOptions({
    ...defaults,
    mutationFn: async (input: typeof catalogSourcePreviewSchema._input) => {
      const result = await serverFns.catalog.sourcePreview({
        headers,
        data: input,
      });
      return unwrapOwnerResult(result);
    },
  });
}
export function configure() {
  return mutationOptions({
    ...defaults,
    mutationFn: async (input: typeof catalogSourceWriteSchema._input) => {
      const result = await serverFns.catalog.configure({
        headers,
        data: input,
      });
      return unwrapOwnerResult(result);
    },
  });
}
export function createPreview() {
  return mutationOptions({
    ...defaults,
    mutationFn: async (input: typeof catalogCreateSchema._input) => {
      const result = await serverFns.catalog.createPreview({
        headers,
        data: input,
      });
      return unwrapOwnerResult(result);
    },
  });
}
export function create() {
  return mutationOptions({
    ...defaults,
    mutationFn: async (input: typeof catalogCreateWriteSchema._input) => {
      const result = await serverFns.catalog.create({ headers, data: input });
      return unwrapOwnerResult(result);
    },
  });
}
export function fork() {
  return mutationOptions({
    ...defaults,
    mutationFn: async (input: typeof catalogForkSchema._input) => {
      const result = await serverFns.catalog.fork({ headers, data: input });
      return unwrapOwnerResult(result);
    },
  });
}
export function withdraw() {
  return mutationOptions({
    ...defaults,
    mutationFn: async (input: typeof catalogLocalWithdrawSchema._input) => {
      const result = await serverFns.catalog.withdraw({ headers, data: input });
      return unwrapOwnerResult(result);
    },
  });
}
export function importLocal() {
  return mutationOptions({
    ...defaults,
    mutationFn: async (input: typeof catalogLocalWriteSchema._input) => {
      const query = input.providerId
        ? `?providerId=${encodeURIComponent(input.providerId)}&revision=${input.revision}`
        : "";
      const response = await fetch(
        `/api/management/v1/catalog/local/import${query}`,
        {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/json" },
          body: input.document,
          signal: AbortSignal.timeout(35_000),
        },
      );
      if (!response.ok) {
        const [error, body] = await tryCatch(() => response.json());
        const parsed = failureSchema.safeParse(body);
        if (!error && parsed.success) {
          throw authError(parsed.data.error);
        }
        throw new OwnerRequestError(
          "CATALOG_INCOMPATIBLE",
          "Definition import failed. Check strict JSON, the supported setup profile and current revision. Your input is retained.",
        );
      }
      return { imported: true };
    },
  });
}
