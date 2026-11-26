import { createFileRoute } from "@tanstack/react-router";
import { WorkspaceConnectionLayout } from "../../../../../../components/workspaces/workspace-connections";

export const Route = createFileRoute(
  "/_protected/workspaces/$workspaceId/connections/$connectionId",
)({
  component: Screen,
});

function Screen() {
  const { connectionId } = Route.useParams();
  return <WorkspaceConnectionLayout key={connectionId} id={connectionId} />;
}
