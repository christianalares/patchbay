import {
  upstreamOAuthGuidanceStatusSchema,
  upstreamOAuthPreviewSchema,
} from "@patchbay/contracts";
import { queryOptions } from "@tanstack/react-query";
import { upstreamOAuthRequest } from "../lib/upstream-oauth-client";
export function preview(id: string, attemptId: string) {
  return queryOptions({
    queryKey: ["upstream-oauth", id, attemptId],
    meta: { protected: true },
    retry: false,
    gcTime: 0,
    enabled: Boolean(attemptId),
    queryFn: () => {
      return upstreamOAuthRequest(
        id,
        `/attempts/${encodeURIComponent(attemptId)}`,
        upstreamOAuthPreviewSchema,
      );
    },
  });
}

export function guidance(id = "") {
  return queryOptions({
    queryKey: id
      ? ["upstream-oauth-guidance", id]
      : ["upstream-oauth-guidance"],
    meta: { protected: true },
    retry: false,
    gcTime: 0,
    enabled: Boolean(id),
    queryFn: () => {
      return upstreamOAuthRequest(
        id,
        "/guidance",
        upstreamOAuthGuidanceStatusSchema,
      );
    },
  });
}
