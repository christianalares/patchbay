import type { QueryClient } from "@tanstack/react-query";

import { alerts, modals, sheets } from "../overlays";

export function clearProtectedQueries(queryClient: QueryClient) {
  modals.popAllModals();
  alerts.popAllModals();
  sheets.popAllModals();
  queryClient.removeQueries({
    predicate: (query) => query.meta?.protected === true,
  });
}
