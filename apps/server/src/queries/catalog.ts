import { queryOptions } from "@tanstack/react-query";
import { unwrapOwnerResult } from "../lib/owner-client";
import { serverFns } from "../server-fns";
export function browse() {
  return queryOptions({
    queryKey: ["catalog"],
    meta: { protected: true },
    retry: false,
    queryFn: async () => {
      const response = await serverFns.catalog.browse();
      return unwrapOwnerResult(response);
    },
  });
}
