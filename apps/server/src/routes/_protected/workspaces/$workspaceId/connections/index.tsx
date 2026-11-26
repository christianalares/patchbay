import { createFileRoute } from "@tanstack/react-router";
import { WorkspaceConnections } from "../../../../../components/workspaces/workspace-connections";

export const Route = createFileRoute(
  "/_protected/workspaces/$workspaceId/connections/",
)({ component: WorkspaceConnections });
