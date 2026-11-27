import { createFileRoute, notFound } from "@tanstack/react-router";
import {
  canManageConnections,
  WorkspaceConnectionSettings,
} from "../../../../../../../components/workspaces/workspace-connections";

export const Route = createFileRoute(
  "/_protected/workspaces/$workspaceId/connections/$connectionId/settings/",
)({
  beforeLoad: ({ context }) => {
    if (!canManageConnections(context.selectedWorkspace)) {
      throw notFound();
    }
  },
  component: Screen,
});

function Screen() {
  const { connectionId } = Route.useParams();
  return <WorkspaceConnectionSettings id={connectionId} />;
}
