import { queryOptions as createQueryOptions } from "@tanstack/react-query";
import { unwrapOwnerResult } from "../lib/owner-client";
import { serverFns } from "../server-fns";

export function current() {
  return createQueryOptions({
    queryKey: ["owner", "current"],
    meta: { protected: true },
    staleTime: 0,
    retry: false,
    queryFn: async () => {
      const result = await serverFns.owner.current();
      return unwrapOwnerResult(result);
    },
  });
}
