import { Link } from "@tanstack/react-router";
import { alerts } from "../../overlays";
import type { QueryOutput } from "../../queries";
import { ClientLabel } from "../dashboard/client-label";
import { StatusBadge } from "../dashboard/status-badge";
import { Button } from "../ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../ui/collapsible";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../ui/table";

export type ClientRow = {
  group: Pick<QueryOutput["accessGroups"]["inspect"], "id" | "name">;
  authorization: QueryOutput["accessGroups"]["authorizations"][number];
};

export function ClientAuthorizationsTable({
  items,
  showGroup = false,
}: {
  items: ClientRow[];
  showGroup?: boolean;
}) {
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <Table
        aria-label="Connected clients"
        className="[&_th]:px-4 [&_th]:text-muted-foreground [&_th]:font-normal [&_td]:px-4 [&_td]:py-3"
      >
        <TableHeader>
          <TableRow>
            <TableHead>Client</TableHead>
            <TableHead>Status</TableHead>
            {showGroup && <TableHead>Access Group</TableHead>}
            <TableHead>Connected</TableHead>
            <TableHead>Expires</TableHead>
            <TableHead>
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map(({ group, authorization }) => {
            return (
              <TableRow
                key={authorization.id}
                data-authorization-id={authorization.id}
              >
                <TableCell>
                  <Collapsible>
                    <CollapsibleTrigger
                      render={
                        <Button
                          variant="ghost"
                          className="h-auto justify-start p-0 font-normal"
                        />
                      }
                      aria-label={`Details for ${authorization.label}`}
                    >
                      <ClientLabel label={authorization.label} />
                    </CollapsibleTrigger>
                    <CollapsibleContent className="max-w-64 space-y-2 pt-3 text-[11px] text-muted-foreground">
                      <p className="break-all">
                        Client Authorization ID: {authorization.id}
                      </p>
                      <p className="break-all">
                        Client ID: {authorization.clientId}
                      </p>
                    </CollapsibleContent>
                  </Collapsible>
                </TableCell>
                <TableCell>
                  <StatusBadge
                    tone={
                      authorization.status === "active" ? "success" : "muted"
                    }
                  >
                    {authorization.status === "active" ? "Active" : "Inactive"}
                  </StatusBadge>
                </TableCell>
                {showGroup && (
                  <TableCell>
                    <Link
                      to="/access-groups/$groupId"
                      params={{ groupId: group.id }}
                      className="text-muted-foreground hover:text-foreground"
                    >
                      {group.name}
                    </Link>
                  </TableCell>
                )}
                <TableCell className="text-muted-foreground">
                  <time dateTime={authorization.createdAt}>
                    {new Date(authorization.createdAt).toLocaleDateString()}
                  </time>
                </TableCell>
                <TableCell className="text-muted-foreground">
                  <time dateTime={authorization.expiresAt}>
                    {new Date(authorization.expiresAt).toLocaleDateString()}
                  </time>
                </TableCell>
                <TableCell className="text-right">
                  {authorization.status === "active" && (
                    <Button
                      variant="outline"
                      aria-label="Revoke authorization"
                      onClick={() => {
                        alerts.pushModal("revokeClientAuthorization", {
                          id: group.id,
                          authorization,
                        });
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
  );
}
