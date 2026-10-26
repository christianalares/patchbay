import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { z } from "zod";
import { Icon } from "../../../components/icon";
import { ProviderLogo } from "../../../components/provider-logo";
import { Button, buttonVariants } from "../../../components/ui/button";
import { Card, CardContent } from "../../../components/ui/card";
import { queryOptions } from "../../../queries";

export const Route = createFileRoute("/_protected/connections/")({
  validateSearch: z.object({
    upstreamAttempt: z.uuid().optional(),
    catalogUpdate: z.uuid().optional(),
    connection: z.uuid().optional(),
  }),
  beforeLoad: ({ search }) => {
    if (search.connection) {
      if (search.catalogUpdate) {
        throw redirect({
          to: "/connections/$connectionId/update",
          params: { connectionId: search.connection },
          search: {
            catalogUpdate: search.catalogUpdate,
            upstreamAttempt: search.upstreamAttempt,
          },
          replace: true,
        });
      }
      throw redirect({
        to: "/connections/$connectionId/authentication",
        params: { connectionId: search.connection },
        search: { upstreamAttempt: search.upstreamAttempt },
        replace: true,
      });
    }
  },
  component: Connections,
});
function Connections() {
  const connections = useQuery(queryOptions.connections.list());
  return (
    <main className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Connections</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            Your apps and MCP servers. Keep each source account in its own named
            Connection.
          </p>
        </div>
        <Link
          className={buttonVariants({
            size: "lg",
            className: "h-10 gap-2 px-4 text-sm shadow-xs",
          })}
          to="/connections/new"
        >
          <Icon name="plus" />
          Add Connection
        </Link>
      </div>
      {connections.isPending && <p role="status">Loading Connections…</p>}
      {connections.error && (
        <div role="alert">
          {connections.error.message}{" "}
          <Button variant="outline" onClick={() => void connections.refetch()}>
            Retry
          </Button>
        </div>
      )}
      {connections.data &&
        (connections.data.length === 0 ? (
          <Card>
            <CardContent>
              <h2 className="font-medium">No Connections yet</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Connect an app or add your own MCP server.
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {connections.data.map((connection) => {
              const savedCredentials =
                Number(connection.credential.configured) +
                connection.credentialScopes.length;
              const attention =
                connection.credential.status === "reauth-required" ||
                connection.credentialScopes.some(
                  (scope) => scope.credentialStatus === "reauth-required",
                );
              return (
                <Link
                  key={connection.id}
                  aria-label={`Inspect ${connection.name}`}
                  to="/connections/$connectionId"
                  params={{ connectionId: connection.id }}
                  className="group flex min-w-0 flex-col gap-4 rounded-xl border bg-card p-5 shadow-xs transition-colors hover:border-primary/40 focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <div className="flex w-full items-start gap-3">
                    <ProviderLogo
                      providerId={
                        connection.catalog?.applied.origin === "bundled"
                          ? connection.catalog.applied.providerId
                          : undefined
                      }
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <h2 className="break-words font-semibold">
                        {connection.name}
                      </h2>
                      <p className="text-xs text-muted-foreground">
                        {connection.providerName} · {savedCredentials} saved
                        credential{savedCredentials === 1 ? "" : "s"}
                        {connection.sourceIdentity
                          ? ` · ${connection.sourceIdentity}`
                          : ""}
                      </p>
                    </div>
                    <Icon
                      name="arrowRight"
                      className="mt-1 size-4 shrink-0 text-muted-foreground group-hover:text-primary"
                    />
                  </div>
                  <p className="w-full break-all text-xs leading-relaxed text-muted-foreground">
                    {connection.endpoint}
                  </p>
                  <div className="mt-auto w-full border-t pt-3">
                    <p
                      className={
                        attention
                          ? "text-sm text-destructive"
                          : "text-sm text-muted-foreground"
                      }
                    >
                      {attention
                        ? "Authentication needs attention"
                        : !connection.credential.configured &&
                            connection.credential.type !== "none"
                          ? "Finish authentication"
                          : "Saved · refresh tools to check access"}
                    </p>
                    {connection.catalog?.pending && (
                      <p className="text-sm">App update available</p>
                    )}
                  </div>
                </Link>
              );
            })}
          </div>
        ))}
    </main>
  );
}
