import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { ConnectionEditPage } from "../../../../../components/connections/connection-pages";
export const Route = createFileRoute(
  "/_protected/connections/$connectionId/security/",
)({
  validateSearch: z.object({ operation: z.string().max(4096).optional() }),
  component: Screen,
});
function Screen() {
  const { connectionId } = Route.useParams();
  const search = Route.useSearch();
  return (
    <ConnectionEditPage
      id={connectionId}
      view="security"
      operationKey={search.operation ?? ""}
    />
  );
}
