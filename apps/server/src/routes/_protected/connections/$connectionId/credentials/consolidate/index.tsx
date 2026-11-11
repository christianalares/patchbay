import { createFileRoute } from "@tanstack/react-router";
import { CredentialScopePage } from "../../../../../../components/connections/credential-scope-page";
export const Route = createFileRoute(
  "/_protected/connections/$connectionId/credentials/consolidate/",
)({ component: Screen });
function Screen() {
  const params = Route.useParams();
  return (
    <CredentialScopePage
      key={params.connectionId}
      id={params.connectionId}
      mode="consolidate"
    />
  );
}
