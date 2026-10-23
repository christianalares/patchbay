import type { QueryClient } from "@tanstack/react-query";

export function clearProtectedQueries(queryClient: QueryClient) {
  queryClient.removeQueries({
    predicate: (query) => query.meta?.protected === true,
  });
}
