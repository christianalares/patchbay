import { queryOptions } from "@tanstack/react-query";
import { unwrapRequestResult } from "../lib/request-result";
import { serverFns } from "../server-fns";

export function inspect(invitationId: string) {
  return queryOptions({
    queryKey: ["invitations", invitationId] as const,
    meta: { protected: true },
    retry: false,
    queryFn: async ({ signal }) => {
      const result = await serverFns.invitations.inspect({
        data: { invitationId },
        signal,
      });
      return unwrapRequestResult(result);
    },
  });
}
