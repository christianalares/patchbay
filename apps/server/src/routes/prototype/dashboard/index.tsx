import { createFileRoute, notFound } from "@tanstack/react-router";
import { dashboardSearch } from "../../../components/prototype/dashboard-data";
import { DashboardPrototype } from "../../../components/prototype/dashboard-prototype";

export const Route = createFileRoute("/prototype/dashboard/")({
  validateSearch: dashboardSearch,
  beforeLoad: () => {
    if (!import.meta.env.DEV) {
      throw notFound();
    }
  },
  head: () => ({ meta: [{ title: "Patchbay · Dashboard draft" }] }),
  component: DashboardDraft,
});

function DashboardDraft() {
  return <DashboardPrototype search={Route.useSearch()} />;
}
