import { tryCatch } from "@patchbay/utils";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { mutationOptions } from "../../mutations";
import { alerts, modals } from "../../overlays";
import { queryOptions } from "../../queries";
import { ActivityTable } from "../activity/activity-table";
import { MetricCard } from "../dashboard/metric-card";
import { PageHeading } from "../dashboard/page-heading";
import { EmptyState, LoadingRows, QueryError } from "../dashboard/query-state";
import { StatusBadge } from "../dashboard/status-badge";
import { AccessGroupGrantForm } from "../forms/access-group-grant-form";
import { Icon } from "../icon";
import { Button, buttonVariants } from "../ui/button";
import { Card, CardContent } from "../ui/card";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../ui/collapsible";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs";
import { ClientAuthorizationsTable } from "./client-authorizations-table";
import { GroupConnectionsTable } from "./group-connections-table";

export function AccessGroupInspector({ id }: { id: string }) {
  const navigate = useNavigate();
  const [copyStatus, setCopyStatus] = useState("");
  const [grantFormVersion, setGrantFormVersion] = useState(0);
  const groupsQuery = useQuery(queryOptions.accessGroups.list());
  const groupQuery = useQuery(queryOptions.accessGroups.inspect(id));
  const connectionsQuery = useQuery(queryOptions.connections.list());
  const grantMutation = useMutation(mutationOptions.accessGroups.grant());
  const removeGrantMutation = useMutation(
    mutationOptions.accessGroups.removeGrant(),
  );
  const authorizationsQuery = useQuery(
    queryOptions.accessGroups.authorizations(id),
  );
  const activityQuery = useQuery(
    queryOptions.activity.list({ groupId: id, limit: 8 }),
  );
  const group = groupQuery.data;
  const pending = grantMutation.isPending || removeGrantMutation.isPending;

  return (
    <section className="min-w-0">
      <PageHeading
        title={group?.name ?? "Access Group"}
        section="Access Groups"
        description="Choose the connections and tools this group can reach. Its permissions apply to every client authorized to use it."
        badge={group && <StatusBadge>Active</StatusBadge>}
        actions={
          <>
            <Button
              variant="outline"
              className="h-9 gap-2 px-3"
              disabled={!group}
              onClick={() => modals.pushModal("enrollmentReveal", { id })}
            >
              <Icon name="key" />
              Reveal Enrollment Password
            </Button>
            <Button
              variant="outline"
              className="h-9 px-3"
              disabled={
                pending || groupQuery.isFetching || connectionsQuery.isFetching
              }
              onClick={async () => {
                const groupResult = await groupQuery.refetch();
                await connectionsQuery.refetch();
                await authorizationsQuery.refetch();
                await activityQuery.refetch();
                if (!groupResult.error) {
                  grantMutation.reset();
                  setGrantFormVersion((version) => version + 1);
                }
              }}
            >
              Refresh
            </Button>
          </>
        }
      />
      {groupQuery.isPending && <LoadingRows label="Loading Access Group…" />}
      {groupQuery.error && <QueryError message={groupQuery.error.message} />}
      {group && (
        <Tabs
          value={id}
          className="gap-6"
          onValueChange={(value) => {
            if (
              typeof value === "string" &&
              groupsQuery.data?.some((item) => item.id === value)
            ) {
              void navigate({
                to: "/access-groups/$groupId",
                params: { groupId: value },
              });
            }
          }}
        >
          <TabsList
            variant="line"
            className="h-11 w-full justify-start overflow-x-auto border-b p-0"
            aria-label="Access Groups"
          >
            {(groupsQuery.data ?? [group]).map((item) => {
              return (
                <TabsTrigger
                  key={item.id}
                  value={item.id}
                  className="h-11 flex-none gap-2 px-3 text-sm after:bottom-0"
                >
                  {item.name}
                  <span className="rounded bg-muted px-1.5 text-[10px] text-muted-foreground">
                    {item.grants.length}
                  </span>
                </TabsTrigger>
              );
            })}
          </TabsList>
          <TabsContent value={id} className="min-w-0 space-y-6">
            <section aria-label="Connection grants" className="space-y-3">
              <div>
                <h2 className="text-sm font-semibold">Connected apps</h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  What clients in this group can reach. Tool counts reflect last
                  observed definitions.
                </p>
              </div>
              {connectionsQuery.isPending && (
                <LoadingRows label="Loading shared Connections…" />
              )}
              {connectionsQuery.error && (
                <QueryError
                  message={`${connectionsQuery.error.message} Refresh to retry.`}
                />
              )}
              {connectionsQuery.data &&
                (connectionsQuery.data.length ? (
                  <GroupConnectionsTable
                    group={group}
                    connections={connectionsQuery.data}
                    pending={pending}
                    onRemove={(connectionId) => {
                      removeGrantMutation.mutate({
                        id,
                        revision: group.revision,
                        connectionId,
                      });
                    }}
                  />
                ) : (
                  <EmptyState
                    title="No connections added"
                    description="Add a connection on the Connections page first."
                  />
                ))}
              {removeGrantMutation.error && (
                <QueryError message={removeGrantMutation.error.message} />
              )}
              <Collapsible defaultOpen={group.grants.length === 0}>
                <CollapsibleTrigger
                  render={<Button className="h-9 gap-2 px-3" />}
                >
                  <Icon name="plus" />
                  Connect app
                </CollapsibleTrigger>
                <CollapsibleContent
                  keepMounted
                  className="mt-3 max-w-xl rounded-xl border bg-card p-5"
                >
                  {connectionsQuery.data && (
                    <AccessGroupGrantForm
                      key={grantFormVersion}
                      id="access-group-grant"
                      policy={{ id, revision: group.revision }}
                      connections={connectionsQuery.data}
                      grantedConnectionIds={group.grants.map(
                        (grant) => grant.connectionId,
                      )}
                      pending={pending}
                      error={grantMutation.error?.message}
                      onSubmit={(input) => {
                        grantMutation.mutate(input, {
                          onSuccess: () => {
                            setGrantFormVersion((version) => version + 1);
                          },
                        });
                      }}
                    />
                  )}
                </CollapsibleContent>
              </Collapsible>
            </section>
            <section aria-label="Consumer enrollment" className="space-y-3">
              <div className="grid gap-3 lg:grid-cols-3">
                <Card className="border py-4 shadow-none ring-0 lg:col-span-2">
                  <CardContent className="px-4">
                    <p className="mb-2 text-xs text-muted-foreground">
                      {group.privateResource ? "Public MCP URL" : "MCP URL"}
                    </p>
                    <div className="flex min-w-0 items-center gap-2">
                      <code
                        className="min-w-0 flex-1 truncate text-xs"
                        title={group.resource}
                      >
                        {group.resource}
                      </code>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Copy MCP URL"
                        onClick={async () => {
                          const [error] = await tryCatch(() => {
                            return navigator.clipboard.writeText(
                              group.resource,
                            );
                          });
                          setCopyStatus(
                            error
                              ? "Select and copy the MCP URL above."
                              : "MCP URL copied.",
                          );
                        }}
                      >
                        <Icon name="copy" />
                      </Button>
                    </div>
                    {group.privateResource && (
                      <details className="mt-3 text-xs text-muted-foreground">
                        <summary className="cursor-pointer">
                          Private MCP URL
                        </summary>
                        <code className="mt-2 block break-all">
                          {group.privateResource}
                        </code>
                      </details>
                    )}
                  </CardContent>
                </Card>
                <MetricCard
                  title="Clients · active"
                  value={
                    authorizationsQuery.data?.filter(
                      (item) => item.status === "active",
                    ).length ?? "–"
                  }
                />
              </div>
              <p role="status" className="text-xs text-muted-foreground">
                {copyStatus}
              </p>
              <p className="text-xs text-muted-foreground">
                Add this MCP URL in your client. During OAuth sign-in, enter
                this group’s Enrollment Password. The URL uses the configured
                consumer origin.
              </p>
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-sm font-semibold">Connected clients</h2>
                <Button
                  variant="outline"
                  onClick={() => {
                    modals.pushModal("enrollmentReveal", {
                      id,
                      resetGroup: {
                        name: group.name,
                        revision: group.revision,
                        generation: group.generation,
                      },
                    });
                  }}
                >
                  Reset access
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Labels are supplied by clients, not verified people or devices.
              </p>
              {authorizationsQuery.isPending && (
                <LoadingRows label="Loading authorizations…" />
              )}
              {authorizationsQuery.error && (
                <QueryError message={authorizationsQuery.error.message} />
              )}
              {authorizationsQuery.data &&
                (authorizationsQuery.data.length ? (
                  <ClientAuthorizationsTable
                    items={authorizationsQuery.data.map((authorization) => {
                      return { group, authorization };
                    })}
                  />
                ) : (
                  <EmptyState
                    title="No clients connected yet."
                    description="Share this group’s MCP URL and Enrollment Password to enroll a client."
                    icon="terminal"
                  />
                ))}
            </section>
            <section className="space-y-3">
              <h2 className="text-sm font-semibold">Recent calls</h2>
              <p className="text-xs text-muted-foreground">
                Latest calls from this Access Group within the 30-day retention
                window.
              </p>
              {activityQuery.isPending && (
                <LoadingRows label="Loading recent calls…" />
              )}
              {activityQuery.error && (
                <QueryError
                  message={activityQuery.error.message}
                  onRetry={() => {
                    void activityQuery.refetch();
                  }}
                />
              )}
              {activityQuery.data &&
                (activityQuery.data.items.length ? (
                  <ActivityTable items={activityQuery.data.items} />
                ) : (
                  <EmptyState
                    title="No calls yet"
                    description="Calls from clients in this group will appear here."
                    icon="activity"
                  />
                ))}
            </section>
            <div className="flex flex-wrap items-center gap-2 border-t pt-5">
              <Link
                className={buttonVariants({ variant: "outline" })}
                to="/access-groups/$groupId/rename"
                params={{ groupId: id }}
              >
                Rename
              </Link>
              <Button
                variant="destructive"
                disabled={pending}
                onClick={() => alerts.pushModal("removeAccessGroup", { group })}
              >
                Delete Access Group
              </Button>
            </div>
          </TabsContent>
        </Tabs>
      )}
    </section>
  );
}
