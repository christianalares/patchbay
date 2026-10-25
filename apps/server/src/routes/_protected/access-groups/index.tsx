import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Icon } from "../../../components/icon";
import { Button } from "../../../components/ui/button";
import { Card, CardContent } from "../../../components/ui/card";
import { modals } from "../../../overlays";
import { queryOptions } from "../../../queries";

export const Route = createFileRoute("/_protected/access-groups/")({
  component: AccessGroups,
});

function AccessGroups() {
  const groupsQuery = useQuery(queryOptions.accessGroups.list());
  return (
    <main>
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">
            Access Groups
          </h1>
          <p className="mt-3 text-muted-foreground">
            Choose which connections each group can use. Every group has its own
            MCP URL and enrollment password.
          </p>
        </div>
        <Button
          onClick={() => {
            return modals.pushModal("accessGroupEditor", { group: undefined });
          }}
        >
          <Icon name="plus" />
          Create Access Group
        </Button>
      </div>
      {groupsQuery.isPending && (
        <p className="mt-8" role="status">
          Loading Access Groups…
        </p>
      )}
      {groupsQuery.error && (
        <p className="mt-8" role="alert">
          {groupsQuery.error.message}{" "}
          <Button
            variant="outline"
            onClick={() => {
              void groupsQuery.refetch();
            }}
          >
            Retry
          </Button>
        </p>
      )}
      {groupsQuery.data && (
        <div className="mt-8 grid gap-4">
          {groupsQuery.data.length === 0 ? (
            <Card>
              <CardContent>
                <h2 className="font-medium">No Access Groups yet</h2>
                <p className="mt-2 text-sm text-muted-foreground">
                  Create a group, then choose the connections it can use.
                </p>
              </CardContent>
            </Card>
          ) : (
            groupsQuery.data.map((group) => {
              return (
                <Card key={group.id}>
                  <CardContent className="flex flex-wrap items-center justify-between gap-4">
                    <div className="min-w-0">
                      <h2 className="font-medium">{group.name}</h2>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {group.grants.length} connections
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      aria-label={`Inspect ${group.name}`}
                      onClick={() => {
                        return modals.pushModal("accessGroupInspector", {
                          id: group.id,
                        });
                      }}
                    >
                      Manage
                      <Icon name="arrowRight" />
                    </Button>
                  </CardContent>
                </Card>
              );
            })
          )}
        </div>
      )}
    </main>
  );
}
