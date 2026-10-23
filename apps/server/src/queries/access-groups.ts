import { queryOptions } from "@tanstack/react-query";
import { unwrapOwnerResult } from "../lib/owner-client";
import { serverFns } from "../server-fns";

export function list() {
  return queryOptions({
    queryKey: ["access-groups"],
    meta: { protected: true },
    retry: false,
    queryFn: async () => {
      const result = await serverFns.accessGroups.list();
      return unwrapOwnerResult(result);
    },
  });
}
export function inspect(id: string) {
  return queryOptions({
    queryKey: ["access-groups", id],
    meta: { protected: true },
    retry: false,
    queryFn: async () => {
      const result = await serverFns.accessGroups.inspect({ data: { id } });
      return unwrapOwnerResult(result);
    },
  });
}

export function authorizations(id: string) {
  return queryOptions({
    queryKey: ["access-groups", id, "authorizations"],
    meta: { protected: true },
    retry: false,
    queryFn: async () => {
      const result = await serverFns.accessGroups.authorizations({
        data: { id },
      });
      return unwrapOwnerResult(result);
    },
  });
}
