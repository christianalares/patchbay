import { createFileRoute, notFound } from "@tanstack/react-router";
import { connectionAuthSearch } from "../../../../../../../components/connections/connection-workspace";
import {
  canManageConnections,
  WorkspaceConnectionAuthentication,
} from "../../../../../../../components/workspaces/workspace-connections";

export const Route = createFileRoute(
  "/_protected/workspaces/$workspaceId/connections/$connectionId/authentication/",
)({
  beforeLoad: ({ context }) => {
    if (!canManageConnections(context.selectedWorkspace)) {
      throw notFound();
    }
  },
  validateSearch: connectionAuthSearch,
  component: Screen,
});

function Screen() {
  const { connectionId } = Route.useParams();
  const search = Route.useSearch();
  return (
    <WorkspaceConnectionAuthentication
      key={search.upstreamAttempt ?? ""}
      id={connectionId}
      attemptId={search.upstreamAttempt ?? ""}
      startFailed={search.startFailed ?? false}
    />
  );
}
