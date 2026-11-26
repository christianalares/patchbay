import { queryOptions } from "@tanstack/react-query";
import { unwrapOwnerResult } from "../lib/owner-client";
import { unwrapRequestResult } from "../lib/request-result";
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

export function personalAuthorizations(personalId: string) {
  return queryOptions({
    queryKey: ["consumer", personalId, "authorizations"],
    meta: { protected: true },
    retry: false,
    queryFn: async ({ signal }) => {
      const result = await serverFns.consumer.personalAuthorizations({
        data: { id: personalId },
        signal,
      });
      return unwrapRequestResult(result);
    },
  });
}
