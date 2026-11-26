import { createFileRoute } from "@tanstack/react-router";
import { useContext } from "react";
import { ConnectionWorkspaceContext } from "../../../../../../../../components/connections/connection-workspace";
import { ToolReview } from "../../../../../../../../components/tool-policies/tool-review";

export const Route = createFileRoute(
  "/_protected/workspaces/$workspaceId/connections/$connectionId/tools/$toolId/",
)({ component: Screen });

function Screen() {
  const destination = useContext(ConnectionWorkspaceContext);
  const { connectionId, toolId } = Route.useParams();
  if (!destination?.manage) {
    return (
      <p role="alert">
        Workspace Owners and Admins review tools in Shared Workspaces.
      </p>
    );
  }
  return (
    <ToolReview key={toolId} connectionId={connectionId} toolId={toolId} />
  );
}
