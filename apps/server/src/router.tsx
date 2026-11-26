import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import {
  connectionWorkspaceSchema,
  workspaceAccessDenied,
} from "./lib/connection-workspace";
import {
  clearDeniedWorkspaceQueries,
  clearProtectedQueries,
} from "./lib/protected-cache";
import { RequestResultError } from "./lib/request-result";
import { routeTree } from "./routeTree.gen";

export function getRouter() {
  const refreshingWorkspace = new Set<string>();

  function handleAccessError(error: Error, workspaceConnection: unknown) {
    if (error instanceof RequestResultError && error.code === "UNAUTHORIZED") {
      clearProtectedQueries(queryClient);
      if (typeof window !== "undefined") {
        window.location.replace("/login");
      }
      return;
    }
    if (!workspaceAccessDenied(error)) {
      return;
    }

    const scope = connectionWorkspaceSchema.safeParse(workspaceConnection);
    if (!scope.success) {
      return;
    }
    const { personalId, workspaceId } = scope.data;
    clearDeniedWorkspaceQueries(queryClient, personalId, workspaceId);
    const activeWorkspace = router.state.matches.some(({ params }) => {
      return "workspaceId" in params && params.workspaceId === workspaceId;
    });
    if (
      typeof window !== "undefined" &&
      activeWorkspace &&
      !refreshingWorkspace.has(workspaceId)
    ) {
      refreshingWorkspace.add(workspaceId);
      void router
        .invalidate()
        .finally(() => refreshingWorkspace.delete(workspaceId));
    }
  }

  const queryClient = new QueryClient({
    queryCache: new QueryCache({
      onError(error, query) {
        handleAccessError(error, query.meta?.workspaceConnection);
      },
    }),
    mutationCache: new MutationCache({
      onError(error, _variables, _result, mutation) {
        handleAccessError(error, mutation.meta?.workspaceConnection);
      },
    }),
  });
  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
  });

  return router;
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
