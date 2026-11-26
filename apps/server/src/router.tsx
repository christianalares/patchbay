import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { OwnerRequestError } from "./lib/owner-client";
import { clearProtectedQueries } from "./lib/protected-cache";
import { RequestResultError } from "./lib/request-result";
import { routeTree } from "./routeTree.gen";

export function getRouter() {
  function clearExpiredSession(error: Error) {
    if (
      (error instanceof OwnerRequestError ||
        error instanceof RequestResultError) &&
      error.code === "UNAUTHORIZED"
    ) {
      clearProtectedQueries(queryClient);
      if (typeof window !== "undefined") {
        window.location.replace("/login");
      }
    }
  }
  const queryClient = new QueryClient({
    queryCache: new QueryCache({ onError: clearExpiredSession }),
    mutationCache: new MutationCache({ onError: clearExpiredSession }),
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
