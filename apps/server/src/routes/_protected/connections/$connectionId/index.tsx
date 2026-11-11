import { createFileRoute } from "@tanstack/react-router";
import { ConnectionInspector } from "../../../../components/connections/connection-inspector";
export const Route = createFileRoute("/_protected/connections/$connectionId/")({
  component: Screen,
});
function Screen() {
  const { connectionId } = Route.useParams();
  return <ConnectionInspector id={connectionId} section="overview" />;
}
