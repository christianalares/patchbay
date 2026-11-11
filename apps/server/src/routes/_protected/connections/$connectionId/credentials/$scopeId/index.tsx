import { createFileRoute } from "@tanstack/react-router";
import { CredentialScopePage } from "../../../../../../components/connections/credential-scope-page";
export const Route = createFileRoute(
  "/_protected/connections/$connectionId/credentials/$scopeId/",
)({ component: Screen });
function Screen() {
  const params = Route.useParams();
  return (
    <CredentialScopePage
      key={params.scopeId}
      id={params.connectionId}
      mode="replace"
      scopeId={params.scopeId}
    />
  );
}
