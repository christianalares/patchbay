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
          Saved configuration and the last complete tool observation. Probe
          sends controlled discovery traffic for MCP; OpenAPI probes validate
          the applied local description.
        </DialogDescription>
      </DialogHeader>
      {connectionQuery.isPending && <p role="status">Loading Connection…</p>}
      {connectionQuery.error && (
        <p role="alert">{connectionQuery.error.message}</p>
      )}
      {connection && (
        <>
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
          {connection.credential.status === "reauth-required" && (
            <p role="alert">
              This saved credential was rejected. Edit settings to replace it
              before probing again.
            </p>
          )}
          {connection.allowPlaintextCredentials && (
            <p className="text-sm">
              Plaintext credentials explicitly accepted for this internal
              endpoint.
            </p>
          )}
          {connection.catalog && (
            <section className="space-y-2 text-sm">
              <h3 className="font-medium">Applied Provider Definition</h3>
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
                onClick={() => modals.replaceWithModal("catalogUpdate", { id })}
              >
                Review provider update
              </Button>
              {connection.credential.type !== "oauth" && (
                <CatalogGuidance input={{ id: connection.id }} />
              )}
            </section>
          )}
          <div>
            <h3 className="font-medium">Observed tools</h3>
            {connection.tools.length === 0 ? (
              <p className="mt-2 text-muted-foreground">
                No tools observed. Probe this Connection to discover its
                inventory.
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
                        {tool.available ? "Available" : tool.reason}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {tool.id}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          {probeConnectionMutation.error && (
            <p role="alert">{probeConnectionMutation.error.message}</p>
          )}
          {probeConnectionMutation.isSuccess && (
            <p role="status">
              Probe complete.{" "}
              {
                probeConnectionMutation.data.tools.filter((tool) => {
                  return tool.available;
                }).length
              }{" "}
              supported tools.
            </p>
          )}
          <DialogFooter className="flex-wrap">
            {connection.credential.type === "oauth" && (
              <Button
                variant="outline"
                onClick={() => {
                  modals.replaceWithModal("upstreamOAuth", {
                    id: connection.id,
                  });
                }}
              >
                Manage upstream OAuth
              </Button>
            )}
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
              variant="destructive"
              onClick={() => {
                return alerts.pushModal("removeConnection", {
                  connection,
                });
              }}
            >
              Remove Connection
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                return modals.replaceWithModal("connectionEditor", {
                  connection,
                });
              }}
            >
              Edit settings
            </Button>
            <Button
              disabled={probeConnectionMutation.isPending}
              onClick={() => {
                return probeConnectionMutation.mutate({
                  id,
                });
              }}
            >
              {probeConnectionMutation.isPending ? "Probing…" : "Probe tools"}
            </Button>
          </DialogFooter>
        </>
      )}
    </DialogContent>
  );
}
