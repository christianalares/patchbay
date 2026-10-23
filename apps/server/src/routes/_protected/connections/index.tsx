import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Icon } from "../../../components/icon";
import { Button } from "../../../components/ui/button";
import { Card, CardContent } from "../../../components/ui/card";
import { modals } from "../../../overlays";
import { queryOptions } from "../../../queries";

export const Route = createFileRoute("/_protected/connections/")({
  component: Connections,
});
function Connections() {
  const connectionsQuery = useQuery(queryOptions.connections.list());
  return (
    <main>
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Connections</h1>
          <p className="mt-3 text-muted-foreground">
            Named endpoints with independent credentials and account scope.
          </p>
        </div>
        <Button
          onClick={() =>
            modals.pushModal("connectionEditor", { connection: undefined })
          }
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
        <div className="mt-8 grid gap-4">
          {connectionsQuery.data.length === 0 ? (
            <Card>
              <CardContent>
                <h2 className="font-medium">No Connections yet</h2>
                <p className="mt-2 text-sm text-muted-foreground">
                  Add a remote MCP endpoint, then probe its tools.
                </p>
              </CardContent>
            </Card>
          ) : (
            connectionsQuery.data.map((connection) => {
              return (
                <Card key={connection.id}>
                  <CardContent className="flex flex-wrap items-center justify-between gap-4">
                    <div className="min-w-0">
                      <h2 className="font-medium">{connection.name}</h2>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {connection.providerName} · {connection.credential.type}
                      </p>
                      <p className="mt-2 break-all text-xs text-muted-foreground">
                        {connection.endpoint}
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      aria-label={`Inspect ${connection.name}`}
                      onClick={() =>
                        modals.pushModal("connectionInspector", {
                          id: connection.id,
                        })
                      }
                    >
                      Inspect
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
