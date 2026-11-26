import { queryOptions as createQueryOptions } from "@tanstack/react-query";
import { unwrapRequestResult } from "../lib/request-result";
import { serverFns } from "../server-fns";

export function list() {
  return createQueryOptions({
    queryKey: ["workspaces", "list"],
    meta: { protected: true },
    retry: false,
    queryFn: async () => {
      const result = await serverFns.workspaces.list();
      return unwrapRequestResult(result);
    },
  });
}

export function inspect(id: string) {
  return createQueryOptions({
    queryKey: ["workspaces", "inspect", id],
    meta: { protected: true },
    retry: false,
    queryFn: async () => {
      const result = await serverFns.workspaces.inspect({ data: { id } });
      return unwrapRequestResult(result);
    },
  });
}
