import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { PageHeading } from "../../../components/dashboard/page-heading";
import {
  EmptyState,
  LoadingRows,
  QueryError,
} from "../../../components/dashboard/query-state";
import { StatusBadge } from "../../../components/dashboard/status-badge";
import { accessModeLabels } from "../../../components/forms/access-mode-choices";
import { Icon } from "../../../components/icon";
import { buttonVariants } from "../../../components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../../components/ui/table";
import { queryOptions } from "../../../queries";

export const Route = createFileRoute("/_protected/access-groups/")({
  component: AccessGroups,
});

function AccessGroups() {
  const groupsQuery = useQuery(queryOptions.accessGroups.list());
  const connectionsQuery = useQuery(queryOptions.connections.list());
  return (
    <main className="min-w-0 space-y-5">
      <PageHeading
        title="Access Groups"
        description="Choose which shared connections each group can use. Every group has its own MCP URL and Enrollment Password."
        actions={
          <Link
            to="/access-groups/new"
            className={buttonVariants({ className: "h-9 gap-2 px-3" })}
          >
            <Icon name="plus" />
            Create Access Group
          </Link>
        }
      />
      {groupsQuery.isPending && <LoadingRows label="Loading Access Groups…" />}
      {groupsQuery.error && (
        <QueryError
          message={groupsQuery.error.message}
          onRetry={() => {
            void groupsQuery.refetch();
          }}
        />
      )}
      {connectionsQuery.error && (
        <QueryError
          title="Connection names could not be loaded"
          message={connectionsQuery.error.message}
          onRetry={() => {
            void connectionsQuery.refetch();
          }}
        />
      )}
      {groupsQuery.data &&
        (groupsQuery.data.length === 0 ? (
          <EmptyState
            title="No Access Groups yet"
            description="Create a group, then choose the connections it can use."
            icon="users"
          />
        ) : (
          <div className="overflow-hidden rounded-xl border bg-card">
            <Table
              aria-label="Access Groups"
              className="[&_th]:px-4 [&_th]:font-normal [&_th]:text-muted-foreground [&_td]:px-4 [&_td]:py-4"
            >
              <TableHeader>
                <TableRow>
                  <TableHead>Access Group</TableHead>
                  <TableHead>Connected apps</TableHead>
                  <TableHead>Access</TableHead>
                  <TableHead>
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {groupsQuery.data.map((group) => {
                  return (
                    <TableRow key={group.id}>
                      <TableCell className="font-medium">
                        {group.name}
                      </TableCell>
                      <TableCell className="max-w-72 whitespace-normal text-muted-foreground">
                        {group.grants.length
                          ? group.grants
                              .map((grant) => {
                                const connection = connectionsQuery.data?.find(
                                  (connection) => {
                                    return connection.id === grant.connectionId;
                                  },
                                );
                                return connection?.name ?? "Connection";
                              })
                              .join(", ")
                          : "No connections added"}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-2">
                          {[
                            ...new Set(group.grants.map((grant) => grant.mode)),
                          ].map((mode) => {
                            return (
                              <StatusBadge
                                key={mode}
                                tone={
                                  mode === "all"
                                    ? "success"
                                    : mode === "read-only"
                                      ? "info"
                                      : "warning"
                                }
                              >
                                {accessModeLabels[mode]}
                              </StatusBadge>
                            );
                          })}
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <Link
                          to="/access-groups/$groupId"
                          params={{ groupId: group.id }}
                          className={buttonVariants({
                            variant: "ghost",
                            className: "text-muted-foreground",
                          })}
                          aria-label={`Inspect ${group.name}`}
                        >
                          Manage
                          <Icon name="chevronRight" />
                        </Link>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        ))}
    </main>
  );
}
