import { queryOptions as createQueryOptions } from "@tanstack/react-query";
import { unwrapRequestResult } from "../lib/request-result";
import { serverFns } from "../server-fns";

export function workspace() {
  return createQueryOptions({
    queryKey: ["identity", "workspace"],
    meta: { protected: true },
    staleTime: 0,
    retry: false,
    queryFn: async () => {
      const result = await serverFns.identity.workspace();
      return unwrapRequestResult(result);
    },
  });
}

export function operatorConfirmation() {
  return createQueryOptions({
    queryKey: ["identity", "operator-confirmation"],
    meta: { protected: true },
    staleTime: 0,
    retry: false,
    queryFn: async () => {
      const result = await serverFns.identity.operatorConfirmation();
      return unwrapRequestResult(result);
    },
  });
}
