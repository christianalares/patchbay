import { useMutation, useQuery } from "@tanstack/react-query";
import { mutationOptions } from "../../mutations";
import { alerts, modals } from "../../overlays";
import { queryOptions } from "../../queries";
import { CatalogGuidance } from "../catalog/catalog-guidance";
import { Button } from "../ui/button";
import {
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { CredentialScopes } from "./credential-scopes";

export function ConnectionInspector({ id }: { id: string }) {
  const connectionQuery = useQuery(queryOptions.connections.inspect(id));
  const probeConnectionMutation = useMutation(
    mutationOptions.connections.probe(),
  );
  const connection = connectionQuery.data;
  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{connection?.name ?? "Connection"}</DialogTitle>
        <DialogDescription>
          Manage this connection, its credentials, and available tools.
        </DialogDescription>
      </DialogHeader>
      {connectionQuery.isPending && <p role="status">Loading Connection…</p>}
      {connectionQuery.error && (
        <p role="alert">{connectionQuery.error.message}</p>
      )}
      {connection && (
        <>
          <p className="text-sm text-muted-foreground">
            {connection.providerName} ·{" "}
            {connection.tools.filter((tool) => tool.available).length} tools
          </p>
          <details className="space-y-3 text-sm">
            <summary className="cursor-pointer text-muted-foreground">
              Technical details
            </summary>
            <dl className="grid gap-3 break-all text-sm">
              <div>
                <dt className="text-muted-foreground">Provider</dt>
                <dd>{connection.providerName}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">
                  {connection.adapter === "openapi"
                    ? "Service base URL"
                    : "MCP endpoint"}
                </dt>
                <dd>{connection.endpoint}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Connection ID</dt>
                <dd>{connection.id}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Profile</dt>
                <dd>
                  {connection.adapter === "openapi"
                    ? "OpenAPI"
                    : connection.protocolVersion}{" "}
                  · {connection.network} · {connection.credential.type}
                  {connection.credential.headerName
                    ? ` (${connection.credential.headerName})`
                    : ""}
                </dd>
              </div>
            </dl>
          </details>
          {connection.credential.status === "reauth-required" && (
            <p role="alert">
              The app rejected the saved credentials. Update the token or sign
              in again.
            </p>
          )}
          {connection.allowPlaintextCredentials && (
            <p className="text-sm">
              Plaintext credentials explicitly accepted for this internal
              endpoint.
            </p>
          )}
          {connection.catalog && (
            <details className="space-y-2 text-sm">
              <summary className="cursor-pointer">
                App setup and updates
              </summary>

              <p className="break-all">
                {connection.catalog.applied.origin} /{" "}
                {connection.catalog.applied.providerId} r
                {connection.catalog.applied.revision} ·{" "}
                {connection.catalog.applied.digest}
              </p>
              {connection.catalog.pending && (
                <p role="status">
                  Pending provider change: r
                  {connection.catalog.pending.revision} ·{" "}
                  {connection.catalog.pending.status}. Applied setup remains
                  active.
                </p>
              )}
              <Button
                variant="outline"
                onClick={() => {
                  return modals.replaceWithModal("catalogUpdate", { id });
                }}
              >
                Review provider update
              </Button>
              {connection.adapter === "openapi" && (
                <Button
                  variant="outline"
                  onClick={() => {
                    return modals.replaceWithModal("openapiImporter", {
                      connection,
                    });
                  }}
                >
                  Import OpenAPI
                </Button>
              )}
              <Button
                variant="outline"
                onClick={() => {
                  return modals.replaceWithModal("connectionEditor", {
                    connection,
                    simple: connection.adapter === "remote-mcp",
                  });
                }}
              >
                Edit settings
              </Button>
              {connection.credential.type !== "oauth" && (
                <CatalogGuidance input={{ id: connection.id }} />
              )}
            </details>
          )}
          {!connection.catalog &&
            connection.adapter === "remote-mcp" &&
            ["bearer", "header"].includes(connection.credential.type) && (
              <CredentialScopes connection={connection} />
            )}
          <details>
            <summary className="cursor-pointer font-medium">
              Available tools
            </summary>
            {connection.tools.length === 0 ? (
              <p className="mt-2 text-muted-foreground">
                Refresh tools to see what this app can do.
              </p>
            ) : (
              <ul className="mt-2 space-y-3">
                {connection.tools.map((tool) => {
                  return (
                    <li
                      key={tool.id}
                      className="break-all rounded-md border p-3"
                    >
                      <span className="font-medium">{tool.name}</span>
                      {connection.adapter === "openapi" && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            return modals.replaceWithModal(
                              "openapiSecurityEditor",
                              { connection, operationKey: tool.name },
                            );
                          }}
                        >
                          Choose operation security
                        </Button>
                      )}
                      <p className="mt-1 text-xs text-muted-foreground">
                        {tool.available
                          ? `Available · ${tool.credentialId ? (connection.credentialScopes.find((scope) => scope.id === tool.credentialId)?.label ?? "Credential scope") : "Primary credential"}`
                          : tool.reason}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </details>
          {probeConnectionMutation.error && (
            <p role="alert">{probeConnectionMutation.error.message}</p>
          )}
          {probeConnectionMutation.isSuccess && (
            <p role="status">
              Tools refreshed.{" "}
              {
                probeConnectionMutation.data.tools.filter((tool) => {
                  return tool.available;
                }).length
              }{" "}
              supported tools.
            </p>
          )}
          <DialogFooter className="flex-wrap">
            {(connection.credential.type === "bearer" ||
              connection.credential.type === "header") && (
              <Button
                variant="outline"
                onClick={() => {
                  return modals.replaceWithModal("connectionEditor", {
                    connection,
                    tokenOnly: true,
                  });
                }}
              >
                Update token
              </Button>
            )}

            {connection.credential.type === "oauth" && (
              <Button
                variant="outline"
                onClick={() => {
                  modals.replaceWithModal("upstreamOAuth", {
                    id: connection.id,
                  });
                }}
              >
                Sign in / reconnect
              </Button>
            )}
            {connection.adapter === "openapi" && !connection.catalog && (
              <Button
                variant="outline"
                onClick={() => {
                  return modals.replaceWithModal("openapiImporter", {
                    connection,
                  });
                }}
              >
                Import OpenAPI
              </Button>
            )}
            <Button
              variant="destructive"
              onClick={() => {
                return alerts.pushModal("removeConnection", {
                  connection,
                });
              }}
            >
              Remove Connection
            </Button>
            {!connection.catalog && (
              <Button
                variant="outline"
                onClick={() => {
                  return modals.replaceWithModal("connectionEditor", {
                    connection,
                    simple: connection.adapter === "remote-mcp",
                  });
                }}
              >
                Edit settings
              </Button>
            )}
            <Button
              disabled={probeConnectionMutation.isPending}
              onClick={() => {
                return probeConnectionMutation.mutate({
                  id,
                });
              }}
            >
              {probeConnectionMutation.isPending
                ? "Refreshing…"
                : "Refresh tools"}
            </Button>
          </DialogFooter>
        </>
      )}
    </DialogContent>
  );
}
