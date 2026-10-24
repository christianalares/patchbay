import type { activityListSchema } from "@patchbay/contracts";
import { queryOptions } from "@tanstack/react-query";
import { unwrapOwnerResult } from "../lib/owner-client";
import { serverFns } from "../server-fns";

export function list(input: typeof activityListSchema._input = {}) {
  return queryOptions({
    queryKey: ["activity", input],
    meta: { protected: true },
    retry: false,
    staleTime: 0,
    queryFn: async () => {
      const result = await serverFns.activity.list({ data: input });
      return unwrapOwnerResult(result);
    },
  });
}
