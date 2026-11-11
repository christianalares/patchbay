import { createFileRoute } from "@tanstack/react-router";
import { AccessGroupInspector } from "../../../../components/access-groups/access-group-inspector";
export const Route = createFileRoute("/_protected/access-groups/$groupId/")({
  component: Screen,
});
function Screen() {
  const { groupId } = Route.useParams();
  return <AccessGroupInspector key={groupId} id={groupId} />;
}
