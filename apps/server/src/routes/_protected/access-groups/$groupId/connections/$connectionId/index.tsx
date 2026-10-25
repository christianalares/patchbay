import { createFileRoute, Link } from "@tanstack/react-router";
import { ToolPolicyInspector } from "../../../../../../components/tool-policies/tool-policy-inspector";
export const Route = createFileRoute(
  "/_protected/access-groups/$groupId/connections/$connectionId/",
)({ component: Screen });
function Screen() {
  const { groupId, connectionId } = Route.useParams();
  return (
    <div className="space-y-6">
      <Link
        to="/access-groups/$groupId"
        params={{ groupId }}
        className="text-sm text-muted-foreground hover:underline"
      >
        ← Group permissions and clients
      </Link>
      <ToolPolicyInspector
        key={`${groupId}:${connectionId}`}
        id={groupId}
        connectionId={connectionId}
      />
    </div>
  );
}
