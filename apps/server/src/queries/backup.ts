import { queryOptions } from "@tanstack/react-query";
import { unwrapOwnerResult } from "../lib/owner-client";
import { serverFns } from "../server-fns";

export function status() {
  return queryOptions({
    queryKey: ["backup-status"],
    meta: { protected: true },
    retry: false,
    queryFn: async () => {
      const result = await serverFns.backup.status();
      return unwrapOwnerResult(result);
    },
  });
}
