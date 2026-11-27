import { queryOptions } from "@tanstack/react-query";
import {
  type ConnectionWorkspace,
  connectionQueryKey,
  workspaceConnectionMeta,
} from "../lib/connection-workspace";
import { unwrapOwnerResult } from "../lib/owner-client";
import { serverFns } from "../server-fns";

export function slackCliProfiles() {
  return queryOptions({
    queryKey: ["connections", "slack-cli-profiles"],
    meta: { protected: true },
    retry: false,
    staleTime: 0,
    queryFn: async () => {
      const result = await serverFns.connections.slackCliProfiles();
      return unwrapOwnerResult(result);
    },
  });
}

export function list(scope?: ConnectionWorkspace) {
  return queryOptions({
    queryKey: connectionQueryKey(scope),
    meta: { protected: true, ...workspaceConnectionMeta(scope) },
    retry: false,
    queryFn: async () => {
      const result = await serverFns.connections.list({ data: scope });
      return unwrapOwnerResult(result);
    },
  });
}
export function inspect(id: string, scope?: ConnectionWorkspace) {
  return queryOptions({
    queryKey: [...connectionQueryKey(scope), id],
    meta: { protected: true, ...workspaceConnectionMeta(scope) },
    retry: false,
    queryFn: async () => {
      const result = await serverFns.connections.inspect({
        data: { scope, input: { id } },
      });
      return unwrapOwnerResult(result);
    },
  });
}

export function oauthStatus(id: string, scope?: ConnectionWorkspace) {
  return queryOptions({
    queryKey: [...connectionQueryKey(scope), id, "oauth"],
    meta: { protected: true, ...workspaceConnectionMeta(scope) },
    retry: false,
    queryFn: async () => {
      const result = await serverFns.connections.oauthStatus({
        data: { scope, input: { id } },
      });
      return unwrapOwnerResult(result);
    },
  });
}
export function restoreReview(id: string, scope: ConnectionWorkspace) {
  return queryOptions({
    queryKey: [...connectionQueryKey(scope), id, "restore-review"],
    meta: { protected: true, ...workspaceConnectionMeta(scope) },
    retry: false,
    queryFn: async () => {
      const result = await serverFns.connections.restoreReview({
        data: { scope, input: { id } },
      });
      return unwrapOwnerResult(result);
    },
  });
}

export function slackApp() {
  return queryOptions({
    queryKey: ["connections", "slack-app"],
    meta: { protected: true },
    retry: false,
    queryFn: async () => {
      const result = await serverFns.connections.slackApp();
      return unwrapOwnerResult(result);
    },
  });
}
