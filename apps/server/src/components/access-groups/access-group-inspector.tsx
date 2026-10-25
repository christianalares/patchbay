import { tryCatch } from "@patchbay/utils";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ClientOnly, Link } from "@tanstack/react-router";
import { useState } from "react";
import { mutationOptions } from "../../mutations";
import { alerts, modals } from "../../overlays";
import { queryOptions } from "../../queries";
import { AccessGroupGrantForm } from "../forms/access-group-grant-form";
import { accessModeLabels } from "../forms/access-mode-form";
import {
  PageContent,
  PageDescription,
  PageFooter,
  PageHeader,
  PageTitle,
} from "../page";
import { Button, buttonVariants } from "../ui/button";

export function AccessGroupInspector({ id }: { id: string }) {
  const [copyStatus, setCopyStatus] = useState("");
  const [grantFormVersion, setGrantFormVersion] = useState(0);
  const groupQuery = useQuery(queryOptions.accessGroups.inspect(id));
  const connectionsQuery = useQuery(queryOptions.connections.list());
  const grantMutation = useMutation(mutationOptions.accessGroups.grant());
  const removeGrantMutation = useMutation(
    mutationOptions.accessGroups.removeGrant(),
  );
  const authorizationsQuery = useQuery(
    queryOptions.accessGroups.authorizations(id),
  );
  const group = groupQuery.data;
  const pending = grantMutation.isPending || removeGrantMutation.isPending;
  return (
    <PageContent>
      <PageHeader>
        <PageTitle>{group?.name ?? "Access Group"}</PageTitle>
        <PageDescription>
          Choose the connections this group can use, then share its MCP URL and
          enrollment password with your clients.
        </PageDescription>
      </PageHeader>
      {groupQuery.isPending && <p role="status">Loading Access Group…</p>}
      {groupQuery.error && <p role="alert">{groupQuery.error.message}</p>}
      <Button
        variant="outline"
        disabled={
          pending || groupQuery.isFetching || connectionsQuery.isFetching
        }
        onClick={async () => {
          const groupResult = await groupQuery.refetch();
          await connectionsQuery.refetch();
          await authorizationsQuery.refetch();
          if (!groupResult.error) {
            grantMutation.reset();
            setGrantFormVersion((version) => version + 1);
          }
        }}
      >
        Refresh
      </Button>
      {group && (
        <>
          <section
            aria-label="Connection grants"
            className="space-y-5 rounded-lg border p-5"
          >
            <h2 className="font-semibold">Connections</h2>
            {group.grants.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">
                No connections added. Choose one below.
              </p>
            ) : (
              <ul className="mt-3 space-y-3">
                {group.grants.map((grant) => {
                  const connection = connectionsQuery.data?.find(
                    (item) => item.id === grant.connectionId,
                  );
                  const name = connection?.name ?? grant.connectionId;
                  return (
                    <li
                      key={grant.connectionId}
                      className="rounded-lg border p-3"
                    >
                      <p className="font-medium">{name}</p>
                      {connection && (
                        <p className="mt-1 text-sm text-muted-foreground">
                          {connection.providerName}
                        </p>
                      )}
                      <p className="mt-2 text-sm">
                        {accessModeLabels[grant.mode]}
                      </p>

                      <Link
                        className={buttonVariants({
                          variant: "outline",
                          className: "mt-3 mr-2",
                        })}
                        to="/access-groups/$groupId/connections/$connectionId"
                        params={{
                          groupId: id,
                          connectionId: grant.connectionId,
                        }}
                      >
                        Manage {name} tools
                      </Link>
                      <Button
                        className="mt-3"
                        variant="outline"
                        disabled={pending}
                        aria-label={`Remove ${name} grant`}
                        onClick={() => {
                          removeGrantMutation.mutate({
                            id,
                            revision: group.revision,
                            connectionId: grant.connectionId,
                          });
                        }}
                      >
                        Remove from group
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          {connectionsQuery.error && (
            <p role="alert">
              {connectionsQuery.error.message} Refresh to retry.
            </p>
          )}
          {connectionsQuery.isPending && (
            <p role="status">Loading shared Connections…</p>
          )}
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
          {removeGrantMutation.error && (
            <p role="alert">{removeGrantMutation.error.message}</p>
          )}
          <section
            className="space-y-3 rounded-lg border p-5"
            aria-label="Consumer enrollment"
          >
            <h2 className="font-semibold">Connect a client</h2>
            <p className="text-sm text-muted-foreground">
              Add this MCP URL in your client. During OAuth sign-in, enter this
              group’s enrollment password.
            </p>
            <p className="text-sm font-medium">MCP URL</p>
            <ClientOnly>
              <p className="break-all text-sm">
                {typeof window === "undefined"
                  ? ""
                  : `${window.location.origin}/mcp/${id}`}
              </p>
            </ClientOnly>
            <Button
              variant="outline"
              onClick={async () => {
                const [error] = await tryCatch(() => {
                  return navigator.clipboard.writeText(
                    `${window.location.origin}/mcp/${id}`,
                  );
                });
                setCopyStatus(
                  error
                    ? "Select and copy the MCP URL above."
                    : "MCP URL copied.",
                );
              }}
            >
              Copy MCP URL
            </Button>
            <p role="status" className="text-sm">
              {copyStatus}
            </p>
            <Button
              variant="outline"
              onClick={() => modals.pushModal("enrollmentReveal", { id })}
            >
              Reveal Enrollment Password
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                return modals.pushModal("enrollmentReveal", {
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
            <h3 className="font-medium">Connected clients</h3>
            <p className="text-sm text-muted-foreground">
              Labels are supplied by clients, not verified people or devices.
            </p>
            {authorizationsQuery.isPending && (
              <p role="status">Loading authorizations…</p>
            )}
            {authorizationsQuery.error && (
              <p role="alert">{authorizationsQuery.error.message}</p>
            )}
            {authorizationsQuery.data?.length === 0 && (
              <p className="text-sm">No clients connected yet.</p>
            )}
            <ul className="space-y-2">
              {authorizationsQuery.data?.map((item) => {
                return (
                  <li key={item.id} className="rounded-lg border p-3 text-sm">
                    <p className="font-medium">{item.label}</p>
                    <p>
                      {item.status} · expires{" "}
                      {new Date(item.expiresAt).toLocaleDateString()}
                    </p>
                    <details className="mt-2 text-xs text-muted-foreground">
                      <summary className="cursor-pointer">
                        Client details
                      </summary>
                      <p className="break-all">{item.id}</p>
                      <p className="break-all">Client ID: {item.clientId}</p>
                    </details>
                    {item.status === "active" && (
                      <Button
                        className="mt-2"
                        variant="outline"
                        onClick={() => {
                          return alerts.pushModal("revokeClientAuthorization", {
                            id,
                            authorization: item,
                          });
                        }}
                      >
                        Revoke authorization
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
          <PageFooter className="flex-wrap">
            <Button
              variant="destructive"
              disabled={pending}
              onClick={() => {
                return alerts.pushModal("removeAccessGroup", { group });
              }}
            >
              Delete Access Group
            </Button>
            <Link
              className={buttonVariants({ variant: "outline" })}
              to="/access-groups/$groupId/rename"
              params={{ groupId: id }}
            >
              Rename
            </Link>
          </PageFooter>
        </>
      )}
    </PageContent>
  );
}
