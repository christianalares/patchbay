import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { ConnectionAuthentication } from "../../../../../components/connections/connection-pages";
export const Route = createFileRoute(
  "/_protected/connections/$connectionId/authentication/",
)({
  validateSearch: z.object({
    upstreamAttempt: z.uuid().optional(),
    startFailed: z.boolean().optional(),
  }),
  component: Screen,
});
function Screen() {
  const { connectionId } = Route.useParams();
  const search = Route.useSearch();
  return (
    <ConnectionAuthentication
      key={`${connectionId}:${search.upstreamAttempt ?? ""}`}
      id={connectionId}
      attemptId={search.upstreamAttempt ?? ""}
      authorizationError={
        search.startFailed
          ? "Connection saved. Sign-in could not start. Try signing in again."
          : ""
      }
    />
  );
}
