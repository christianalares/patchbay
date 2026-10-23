import { queryOptions } from "@tanstack/react-query";
import { unwrapOwnerResult } from "../lib/owner-client";
import { serverFns } from "../server-fns";

export function list() {
  return queryOptions({
    queryKey: ["management-credentials"],
    meta: { protected: true },
    retry: false,
    queryFn: async () => {
      const result = await serverFns.management.list();
      return unwrapOwnerResult(result);
    },
  });
}
