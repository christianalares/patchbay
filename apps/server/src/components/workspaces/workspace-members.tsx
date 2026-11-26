import { workspaceRoleLabels } from "@patchbay/contracts";
import { useQuery } from "@tanstack/react-query";
import type { ConnectionWorkspace } from "../../lib/connection-workspace";
import { alerts } from "../../overlays";
import { queryOptions } from "../../queries";
import { QueryError } from "../dashboard/query-state";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";

export function WorkspaceMembers({ scope }: { scope: ConnectionWorkspace }) {
  const roster = useQuery(
    queryOptions.workspaces.members(scope.personalId, scope.workspaceId),
  );
  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle>Workspace members</CardTitle>
      </CardHeader>
      <CardContent>
        {roster.error ? (
          <QueryError
            title="Members could not be loaded"
            message={roster.error.message}
            onRetry={() => void roster.refetch()}
          />
        ) : roster.isPending ? (
          <p role="status">Loading Workspace members…</p>
        ) : (
          <ul className="divide-y">
            {roster.data.members.map(({ id, name, role, canRemove }) => {
              return (
                <li
                  key={id}
                  className="flex items-center justify-between gap-4 py-3"
                >
                  <div>
                    <p className="font-medium">{name}</p>
                    <p className="text-sm text-muted-foreground">
                      {workspaceRoleLabels[role]}
                    </p>
                  </div>
                  {canRemove && (
                    <Button
                      aria-label="Remove member"
                      variant="outline"
                      onClick={() =>
                        alerts.pushModal("removeWorkspaceMember", {
                          scope,
                          member: { id, name },
                        })
                      }
                    >
                      Remove member
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
