import { useMutation, useQuery } from "@tanstack/react-query";
import { ClientOnly } from "@tanstack/react-router";
import { useState } from "react";
import { mutationOptions } from "../../mutations";
import { alerts, modals } from "../../overlays";
import { queryOptions } from "../../queries";
import { AccessGroupGrantForm } from "../forms/access-group-grant-form";
import { accessModeLabels } from "../forms/access-mode-form";
import { Button } from "../ui/button";
import {
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";

export function AccessGroupInspector({ id }: { id: string }) {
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
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{group?.name ?? "Access Group"}</DialogTitle>
        <DialogDescription>
          Saved permissions over shared Connections. Each group keeps its own
          grants.
        </DialogDescription>
      </DialogHeader>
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
        Refresh policy
      </Button>
      {group && (
        <>
          <dl className="text-sm">
            <dt className="text-muted-foreground">Access Group ID</dt>
            <dd className="mt-1 break-all">{group.id}</dd>
          </dl>
          <section className="space-y-3" aria-label="Consumer enrollment">
            <h3 className="font-medium">Consumer enrollment</h3>
            <ClientOnly>
              <p className="break-all text-sm">
                {typeof window === "undefined"
                  ? ""
                  : `${window.location.origin}/mcp/${id}`}
              </p>
            </ClientOnly>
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
            <h3 className="font-medium">Client Authorizations</h3>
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
              <p className="text-sm">No Client Authorizations yet.</p>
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
                    <p className="break-all text-xs text-muted-foreground">
                      {item.id}
                    </p>
                    <p className="mt-1 break-all text-xs text-muted-foreground">
                      Client ID: {item.clientId}
                    </p>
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
          <section aria-label="Connection grants">
            <h3 className="font-medium">Connection grants</h3>
            {group.grants.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">
                No Connections granted.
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
                      <p className="mt-1 break-all text-xs text-muted-foreground">
                        {grant.connectionId}
                      </p>
                      <Button
                        className="mt-3 mr-2"
                        variant="outline"
                        onClick={() => {
                          return modals.pushModal("toolPolicyInspector", {
                            id,
                            connectionId: grant.connectionId,
                          });
                        }}
                      >
                        Manage {name} tools
                      </Button>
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
                        Remove grant
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          {connectionsQuery.error && (
            <p role="alert">
              {connectionsQuery.error.message} Refresh policy to retry.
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
          <DialogFooter className="flex-wrap">
            <Button
              variant="destructive"
              disabled={pending}
              onClick={() => {
                return alerts.pushModal("removeAccessGroup", { group });
              }}
            >
              Delete Access Group
            </Button>
            <Button
              variant="outline"
              disabled={pending}
              onClick={() => {
                return modals.replaceWithModal("accessGroupEditor", { group });
              }}
            >
              Rename
            </Button>
          </DialogFooter>
        </>
      )}
    </DialogContent>
  );
}
