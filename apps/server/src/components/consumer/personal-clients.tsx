import { useQuery } from "@tanstack/react-query";
import { workspaceAccessDenied } from "../../lib/connection-workspace";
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
import { ClientWorkspaceAccess } from "./client-workspace-access";

export function PersonalClients({ personalId }: { personalId: string }) {
  const clients = useQuery(
    queryOptions.consumer.personalAuthorizations(personalId),
  );
  const accessDenied = workspaceAccessDenied(clients.error);
  const data = accessDenied ? undefined : clients.data;
  return (
    <main className="min-w-0 space-y-5">
      <PageHeading
        title="Clients"
        description="MCP clients you have authorized to act on your behalf. Names are supplied by the client."
      />
      {clients.isPending && <LoadingRows label="Loading Clients…" />}
      {clients.error && (
        <QueryError
          title={
            data
              ? "Clients could not be refreshed"
              : "Clients could not be loaded"
          }
          message={
            data
              ? "Showing the last loaded settings. Retry to see any recent changes."
              : clients.error.message
          }
          {...(!accessDenied && {
            onRetry: () => {
              void clients.refetch();
            },
          })}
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
              title="No client authorizations yet"
              description="Add the MCP URL to your client and approve its request in your browser."
              icon="terminal"
            />
          ) : (
            <div className="rounded-xl border bg-card">
              <Table aria-label="Client authorizations">
                <TableHeader>
                  <TableRow>
                    <TableHead>Client</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Authorized on</TableHead>
                    <TableHead>
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((item) => {
                    const authorized = item.status === "active";
                    return (
                      <TableRow key={item.id}>
                        <TableCell className="whitespace-normal">
                          <ClientLabel label={item.label} />
                          {item.workspaceAccess && (
                            <ClientWorkspaceAccess
                              personalId={personalId}
                              authorizationId={item.id}
                              access={item.workspaceAccess}
                            />
                          )}
                        </TableCell>
                        <TableCell>
                          <StatusBadge tone={authorized ? "success" : "muted"}>
                            {authorized ? "Authorized" : "Inactive"}
                          </StatusBadge>
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          <time dateTime={item.createdAt}>
                            {new Date(item.createdAt).toLocaleDateString()}
                          </time>
                        </TableCell>
                        <TableCell className="text-right">
                          {authorized && (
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
