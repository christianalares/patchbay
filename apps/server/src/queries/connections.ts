import { queryOptions } from "@tanstack/react-query";
import { unwrapOwnerResult } from "../lib/owner-client";
import { serverFns } from "../server-fns";

export function list() {
  return queryOptions({
    queryKey: ["connections"],
    meta: { protected: true },
    retry: false,
    queryFn: async () => {
      const result = await serverFns.connections.list();
      return unwrapOwnerResult(result);
    },
  });
}
export function inspect(id: string) {
  return queryOptions({
    queryKey: ["connections", id],
    meta: { protected: true },
    retry: false,
    queryFn: async () => {
      const result = await serverFns.connections.inspect({ data: { id } });
      return unwrapOwnerResult(result);
    },
  });
}

export function oauthStatus(id: string) {
  return queryOptions({
    queryKey: ["connections", id, "oauth"],
    meta: { protected: true },
    retry: false,
    queryFn: async () => {
      const result = await serverFns.connections.oauthStatus({ data: { id } });
      return unwrapOwnerResult(result);
    },
  });
}
