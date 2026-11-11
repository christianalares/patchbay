import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { ToolReview } from "../../../../../components/tool-policies/tool-review";
export const Route = createFileRoute(
  "/_protected/connections/$connectionId/tools/$toolId",
)({
  validateSearch: (search: Record<string, unknown>) => {
    const groupId = z.uuid().safeParse(search.groupId);
    return { groupId: groupId.success ? groupId.data : undefined };
  },
  component: Screen,
});
function Screen() {
  const { connectionId, toolId } = Route.useParams();
  const { groupId } = Route.useSearch();
  return (
    <ToolReview connectionId={connectionId} toolId={toolId} groupId={groupId} />
  );
}
