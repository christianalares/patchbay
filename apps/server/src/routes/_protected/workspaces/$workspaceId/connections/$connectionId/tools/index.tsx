import { createFileRoute } from "@tanstack/react-router";
import { WorkspaceConnectionTools } from "../../../../../../../components/workspaces/workspace-connections";

export const Route = createFileRoute(
  "/_protected/workspaces/$workspaceId/connections/$connectionId/tools/",
)({
  component: Screen,
});

function Screen() {
  const { connectionId } = Route.useParams();
  return <WorkspaceConnectionTools id={connectionId} />;
}
