import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";
import { z } from "zod";
import { Icon } from "../../../components/icon";
import { Button } from "../../../components/ui/button";
import { Card, CardContent } from "../../../components/ui/card";
import { modals } from "../../../overlays";
import { type QueryOutput, queryOptions } from "../../../queries";

export const Route = createFileRoute("/_protected/connections/")({
  validateSearch: z.object({
    upstreamAttempt: z.uuid().optional(),
    catalogUpdate: z.uuid().optional(),
    connection: z.uuid().optional(),
  }),
  component: Connections,
});

function Connections() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  useEffect(() => {
    if (search.connection) {
      if (search.catalogUpdate) {
        modals.pushModal("catalogUpdate", {
          id: search.connection,
          attemptId: search.catalogUpdate,
          ...(search.upstreamAttempt
            ? { oauthAttemptId: search.upstreamAttempt }
            : {}),
        });
      } else {
        modals.pushModal("upstreamOAuth", {
          id: search.connection,
          ...(search.upstreamAttempt
            ? { attemptId: search.upstreamAttempt }
            : {}),
        });
      }
      void navigate({ search: {}, replace: true });
    }
  }, [
    search.connection,
    search.upstreamAttempt,
    search.catalogUpdate,
    navigate,
  ]);
  const connectionsQuery = useQuery(queryOptions.connections.list());
  const providers = new Map<string, QueryOutput["connections"]["list"]>();
  for (const connection of connectionsQuery.data ?? []) {
    const connections = providers.get(connection.providerName) ?? [];
    connections.push(connection);
    providers.set(connection.providerName, connections);
  }

  return (
    <main>
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Connections</h1>
          <p className="mt-3 text-muted-foreground">
            Your apps and MCP servers. Add a connection to get started.
          </p>
        </div>
        <Button
          onClick={() => {
            modals.pushModal("addConnection");
          }}
        >
          <Icon name="plus" />
          Add Connection
        </Button>
      </div>
      {connectionsQuery.isPending && (
        <p className="mt-8" role="status">
          Loading Connections…
        </p>
      )}
      {connectionsQuery.error && (
        <p className="mt-8" role="alert">
          {connectionsQuery.error.message}{" "}
          <Button
            variant="outline"
            onClick={() => {
              void connectionsQuery.refetch();
            }}
          >
            Retry
          </Button>
        </p>
      )}
      {connectionsQuery.data && (
        <div className="mt-8 grid gap-8">
          {connectionsQuery.data.length === 0 ? (
            <Card>
              <CardContent>
                <h2 className="font-medium">No Connections yet</h2>
                <p className="mt-2 text-sm text-muted-foreground">
                  Connect an app or add your own MCP server.
                </p>
              </CardContent>
            </Card>
          ) : (
            [...providers]
              .sort(([left], [right]) => {
                return left.localeCompare(right);
              })
              .map(([providerName, connections]) => {
                return (
                  <section key={providerName} aria-label={providerName}>
                    <h2 className="mb-3 text-lg font-semibold">
                      {providerName}
                    </h2>
                    <div className="grid gap-4 sm:grid-cols-2">
                      {connections.map((connection) => {
                        return (
                          <Card key={connection.id}>
                            <CardContent className="flex flex-wrap items-center justify-between gap-4">
                              <div className="min-w-0">
                                <h3 className="font-medium">
                                  {connection.name}
                                </h3>
                                <p className="mt-1 text-sm text-muted-foreground">
                                  {connection.credential.status ===
                                  "reauth-required"
                                    ? connection.credential.type === "oauth"
                                      ? "Sign in again"
                                      : "Needs new credentials"
                                    : !connection.credential.configured &&
                                        connection.credential.type !== "none"
                                      ? connection.credential.type === "oauth"
                                        ? "Sign-in required"
                                        : "Finish setup"
                                      : "Saved connection"}
                                </p>
                                {connection.catalog?.pending && (
                                  <p className="mt-2 text-sm">
                                    App update available
                                  </p>
                                )}
                                <p className="mt-2 break-all text-xs text-muted-foreground">
                                  {connection.endpoint}
                                </p>
                              </div>
                              <Button
                                variant="outline"
                                aria-label={`Inspect ${connection.name}`}
                                onClick={() => {
                                  modals.pushModal("connectionInspector", {
                                    id: connection.id,
                                  });
                                }}
                              >
                                Manage
                                <Icon name="arrowRight" />
                              </Button>
                            </CardContent>
                          </Card>
                        );
                      })}
                    </div>
                  </section>
                );
              })
          )}
        </div>
      )}
    </main>
  );
}
