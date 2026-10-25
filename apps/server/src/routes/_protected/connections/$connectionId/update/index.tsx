import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { CatalogUpdate } from "../../../../../components/catalog/catalog-update";
export const Route = createFileRoute(
  "/_protected/connections/$connectionId/update/",
)({
  validateSearch: z.object({
    catalogUpdate: z.uuid().optional(),
    upstreamAttempt: z.uuid().optional(),
  }),
  component: Screen,
});
function Screen() {
  const { connectionId } = Route.useParams();
  const search = Route.useSearch();
  return (
    <CatalogUpdate
      key={`${connectionId}:${search.catalogUpdate ?? ""}:${search.upstreamAttempt ?? ""}`}
      id={connectionId}
      attemptId={search.catalogUpdate ?? ""}
      oauthAttemptId={search.upstreamAttempt ?? ""}
    />
  );
}
