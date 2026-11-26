import { createFileRoute } from "@tanstack/react-router";
import { ConnectionAppSetup } from "../../../../../../../components/connections/connection-app-setup";
import { connectionAppSearch } from "../../../../../../../components/connections/connection-workspace";

export const Route = createFileRoute(
  "/_protected/workspaces/$workspaceId/connections/new/app/",
)({
  validateSearch: connectionAppSearch,
  component: Screen,
});

function Screen() {
  return <ConnectionAppSetup search={Route.useSearch()} />;
}
