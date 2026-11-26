import { createFileRoute, notFound } from "@tanstack/react-router";
import { CredentialScopePage } from "../../../../../../../../components/connections/credential-scope-page";
import { canManageConnections } from "../../../../../../../../components/workspaces/workspace-connections";

export const Route = createFileRoute(
  "/_protected/workspaces/$workspaceId/connections/$connectionId/credentials/$scopeId/",
)({
  beforeLoad: ({ context }) => {
    if (
      context.selectedWorkspace.kind !== "shared" ||
      !canManageConnections(context.selectedWorkspace)
    ) {
      throw notFound();
    }
  },
  component: Screen,
});

function Screen() {
  const { connectionId, scopeId } = Route.useParams();
  return (
    <CredentialScopePage
      key={scopeId}
      id={connectionId}
      mode="replace"
      scopeId={scopeId}
    />
  );
}
