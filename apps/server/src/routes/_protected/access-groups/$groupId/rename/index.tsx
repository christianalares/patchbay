import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { AccessGroupEditor } from "../../../../../components/access-groups/access-group-editor";
import { type QueryOutput, queryOptions } from "../../../../../queries";
export const Route = createFileRoute(
  "/_protected/access-groups/$groupId/rename/",
)({ component: Screen });
function Screen() {
  const { groupId } = Route.useParams();
  const group = useQuery(queryOptions.accessGroups.inspect(groupId));
  if (group.error && !group.data) {
    return <p role="alert">{group.error.message}</p>;
  }
  return group.data ? (
    <>
      {group.error && (
        <p role="alert">
          Refresh failed: {group.error.message} Your draft is retained.
        </p>
      )}
      <Rename key={groupId} group={group.data} />
    </>
  ) : (
    <p role="status">Loading Access Group…</p>
  );
}
function Rename({
  group: initial,
}: {
  group: QueryOutput["accessGroups"]["inspect"];
}) {
  const [group] = useState(initial);
  return <AccessGroupEditor group={group} />;
}
