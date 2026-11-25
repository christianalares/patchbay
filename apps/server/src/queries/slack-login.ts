import { queryOptions } from "@tanstack/react-query";
import { unwrapOwnerResult } from "../lib/owner-client";
import { serverFns } from "../server-fns";

export function status(attemptId: string) {
  return queryOptions({
    queryKey: ["slack-login", attemptId],
    meta: { protected: true },
    retry: false,
    queryFn: async () => {
      const result = await serverFns.slackLogin.status({ data: { attemptId } });
      return unwrapOwnerResult(result);
    },
  });
}
