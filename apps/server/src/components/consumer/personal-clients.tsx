import { useQuery } from "@tanstack/react-query";
import { alerts } from "../../overlays";
import { queryOptions } from "../../queries";
import { ClientLabel } from "../dashboard/client-label";
import { PageHeading } from "../dashboard/page-heading";
import { EmptyState, LoadingRows, QueryError } from "../dashboard/query-state";
import { StatusBadge } from "../dashboard/status-badge";
import { Button } from "../ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../ui/table";

export function PersonalClients({ personalId }: { personalId: string }) {
  const clients = useQuery(
    queryOptions.consumer.personalAuthorizations(personalId),
  );
  const data = clients.error ? undefined : clients.data;
  return (
    <main className="min-w-0 space-y-5">
      <PageHeading
        title="Clients"
        description="MCP clients you have authorized to act on your behalf in your Personal Workspace. Client names are supplied by the client."
      />
      {clients.isPending && <LoadingRows label="Loading Clients…" />}
      {clients.error && (
        <QueryError
          title="Clients could not be loaded"
          message={clients.error.message}
          onRetry={() => {
            void clients.refetch();
          }}
        />
      )}
      {data && (
        <>
          <section aria-label="MCP URL" className="space-y-2">
            <h2 className="text-sm font-medium">MCP URL</h2>
            <code className="block select-all break-all rounded-md border bg-muted px-3 py-2 text-sm">
              {data.resource}
            </code>
          </section>
          {data.items.length === 0 ? (
            <EmptyState
              title="No clients connected yet"
              description="Add the MCP URL to your client and approve its request in your browser."
              icon="terminal"
            />
          ) : (
            <div className="rounded-xl border bg-card">
              <Table aria-label="Connected clients">
                <TableHeader>
                  <TableRow>
                    <TableHead>Client</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Authorized</TableHead>
                    <TableHead>
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((item) => {
                    const active = item.status === "active";
                    return (
                      <TableRow key={item.id}>
                        <TableCell>
                          <ClientLabel label={item.label} />
                        </TableCell>
                        <TableCell>
                          <StatusBadge tone={active ? "success" : "muted"}>
                            {active ? "Active" : "Inactive"}
                          </StatusBadge>
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          <time dateTime={item.createdAt}>
                            {new Date(item.createdAt).toLocaleDateString()}
                          </time>
                        </TableCell>
                        <TableCell className="text-right">
                          {active && (
                            <Button
                              variant="outline"
                              onClick={() => {
                                alerts.pushModal(
                                  "revokePersonalAuthorization",
                                  { personalId, item },
                                );
                              }}
                            >
                              Revoke authorization
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </>
      )}
    </main>
  );
}
