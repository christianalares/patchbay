import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { alerts } from "../../overlays";
import { queryOptions } from "../../queries";
import { CatalogGuidance } from "../catalog/catalog-guidance";
import { PageContent, PageDescription, PageHeader, PageTitle } from "../page";
import { Button, buttonVariants } from "../ui/button";
import { ConnectionCheck } from "./connection-check";

export function ConnectionInspector({
  id,
  section = "overview",
}: {
  id: string;
  section?: "overview" | "tools";
}) {
  const connectionQuery = useQuery(queryOptions.connections.inspect(id));
  const connection = connectionQuery.data;
  return (
    <PageContent>
      <PageHeader>
        <PageTitle>{section === "tools" ? "Tools" : "Overview"}</PageTitle>
        <PageDescription>
          {section === "tools"
            ? "Inspect the last observed definitions and the credential used for each tool. Access Groups decide what consumers may call."
            : "Review this Connection’s destination, declared source, and setup. Refresh tools to check current upstream access."}
        </PageDescription>
      </PageHeader>
      {connectionQuery.isPending && <p role="status">Loading Connection…</p>}
      {connectionQuery.error && (
        <p role="alert">{connectionQuery.error.message}</p>
      )}
      {connection && (
        <>
          <ConnectionCheck id={id} />
          {section === "overview" ? (
            <>
              <section
                className="space-y-4 rounded-lg border p-5"
                aria-label="Connection identity"
              >
                <h2 className="font-semibold">Destination and source</h2>
                <dl className="grid gap-4 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-muted-foreground">Provider</dt>
                    <dd className="mt-1">{connection.providerName}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Declared source</dt>
                    <dd className="mt-1">
                      {connection.sourceIdentity ??
                        connection.catalog?.applied.account ??
                        "Not declared"}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-muted-foreground">
                      {connection.adapter === "openapi"
                        ? "Service base URL"
                        : "MCP endpoint"}
                    </dt>
                    <dd className="mt-1 break-all">{connection.endpoint}</dd>
                  </div>
                </dl>
                <p className="text-xs text-muted-foreground">
                  Connection names and declared sources are Owner labels. They
                  do not verify identity at the provider. Different source
                  accounts belong in separate Connections.
                </p>
                <Link
                  className={buttonVariants({ variant: "outline" })}
                  to="/connections/$connectionId/settings"
                  params={{ connectionId: id }}
                >
                  Edit settings
                </Link>
              </section>
              {connection.catalog && (
                <section className="space-y-4 rounded-lg border p-5">
                  <h2 className="font-semibold">App setup and updates</h2>
                  {connection.catalog.pending && (
                    <p role="status">
                      Provider update available. The applied setup remains
                      active until you review and apply it.
                    </p>
                  )}
                  <Link
                    className={buttonVariants({ variant: "outline" })}
                    to="/connections/$connectionId/update"
                    params={{ connectionId: id }}
                  >
                    Review provider update
                  </Link>
                  {connection.credential.type !== "oauth" && (
                    <CatalogGuidance input={{ id }} />
                  )}
                </section>
              )}
              <details className="space-y-3 rounded-lg border p-5 text-sm">
                <summary className="cursor-pointer">Technical details</summary>
                <p className="break-all">Connection ID: {id}</p>
                <p>
                  {connection.adapter === "openapi"
                    ? "OpenAPI"
                    : connection.protocolVersion}{" "}
                  · {connection.network}
                </p>
                {connection.allowPlaintextCredentials && (
                  <p>
                    Plaintext credentials explicitly accepted for this internal
                    endpoint.
                  </p>
                )}
              </details>
              <Button
                variant="destructive"
                onClick={() => {
                  return alerts.pushModal("removeConnection", { connection });
                }}
              >
                Remove Connection
              </Button>
            </>
          ) : (
            <section className="space-y-4" aria-label="Available tools">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-semibold">Available tools</h2>
                {connection.adapter === "openapi" && (
                  <Link
                    className={buttonVariants({ variant: "outline" })}
                    to="/connections/$connectionId/import"
                    params={{ connectionId: id }}
                  >
                    Import OpenAPI
                  </Link>
                )}
              </div>
              {connection.tools.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Refresh tools to see what this app can do.
                </p>
              ) : (
                <ul className="divide-y rounded-lg border">
                  {connection.tools.map((tool) => {
                    return (
                      <li key={tool.id} className="space-y-2 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <h3 className="break-all font-medium">{tool.name}</h3>
                          {connection.adapter === "openapi" && (
                            <Link
                              className={buttonVariants({
                                variant: "outline",
                                size: "sm",
                              })}
                              to="/connections/$connectionId/security"
                              params={{ connectionId: id }}
                              search={{ operation: tool.name }}
                            >
                              Choose operation security
                            </Link>
                          )}
                        </div>
                        <p className="text-sm text-muted-foreground">
                          {tool.available
                            ? `Available · ${tool.credentialId ? (connection.credentialScopes.find((scope) => scope.id === tool.credentialId)?.label ?? "Credential scope") : "Primary credential"}`
                            : tool.reason}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}
        </>
      )}
    </PageContent>
  );
}
