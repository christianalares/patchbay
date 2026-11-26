import { createFileRoute, notFound, Outlet } from "@tanstack/react-router";
import { canManageConnections } from "../../../../../../components/workspaces/workspace-connections";

export const Route = createFileRoute(
  "/_protected/workspaces/$workspaceId/connections/new",
)({
  beforeLoad: ({ context }) => {
    if (!canManageConnections(context.selectedWorkspace)) {
      throw notFound();
    }
  },
  component: Outlet,
});
