import { createFileRoute } from "@tanstack/react-router";
import { useContext } from "react";
import { ConnectionWorkspaceContext } from "../../../../../../../components/connections/connection-workspace";
import { ConnectionAccessMatrix } from "../../../../../../../components/workspaces/connection-access-matrix";

export const Route = createFileRoute(
  "/_protected/workspaces/$workspaceId/connections/$connectionId/access/",
)({ component: Screen });

function Screen() {
  const { connectionId } = Route.useParams();
  const scope = useContext(ConnectionWorkspaceContext);
  if (scope?.kind !== "shared" || !scope.manage) {
    return (
      <p role="alert">
        Workspace Owners and Admins manage Shared Connection Grants.
      </p>
    );
  }
  const { workspaceId, personalId } = scope;
  return (
    <ConnectionAccessMatrix
      connectionId={connectionId}
      scope={{ workspaceId, personalId }}
    />
  );
}
