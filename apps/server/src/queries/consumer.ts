import { queryOptions } from "@tanstack/react-query";
import { unwrapOwnerResult } from "../lib/owner-client";
import { serverFns } from "../server-fns";
export function registrations() {
  return queryOptions({
    queryKey: ["consumer", "registrations"],
    meta: { protected: true },
    retry: false,
    queryFn: async () => {
      const result = await serverFns.consumer.registrations();
      return unwrapOwnerResult(result);
    },
  });
}
