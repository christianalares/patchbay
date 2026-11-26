import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { ConnectionMcpSetup } from "../../../../../../../components/connections/connection-editor";

export const Route = createFileRoute(
  "/_protected/workspaces/$workspaceId/connections/new/mcp/",
)({
  validateSearch: z.object({ advanced: z.boolean().optional() }),
  component: Screen,
});

function Screen() {
  const { advanced } = Route.useSearch();
  return <ConnectionMcpSetup advanced={advanced ?? false} />;
}
