import { queryOptions } from "@tanstack/react-query";
import { unwrapOwnerResult } from "../lib/owner-client";
import { serverFns } from "../server-fns";

export function inventory(id?: string, connectionId?: string) {
  return queryOptions({
    queryKey:
      id && connectionId
        ? ["tool-policies", id, connectionId]
        : ["tool-policies"],
    meta: { protected: true },
    retry: false,
    enabled: !!id && !!connectionId,
    queryFn: async () => {
      if (!id || !connectionId) {
        throw new Error("Choose an Access Group and Connection.");
      }
      const result = await serverFns.toolPolicies.inventory({
        data: { id, connectionId },
      });
      return unwrapOwnerResult(result);
    },
  });
}
