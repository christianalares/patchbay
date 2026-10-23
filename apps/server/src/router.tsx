import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { OwnerRequestError } from "./lib/owner-client";
import { routeTree } from "./routeTree.gen";

export function getRouter() {
  function clearExpiredOwner(error: Error) {
    if (error instanceof OwnerRequestError && error.code === "UNAUTHORIZED") {
      queryClient.removeQueries({
        predicate: (query) => query.meta?.protected === true,
      });
      if (typeof window !== "undefined") {
        window.location.replace("/login");
      }
    }
  }
  const queryClient = new QueryClient({
    queryCache: new QueryCache({ onError: clearExpiredOwner }),
    mutationCache: new MutationCache({ onError: clearExpiredOwner }),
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
