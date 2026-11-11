import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type QueryOutput, queryOptions } from "../../queries";
import { StatusBadge } from "../dashboard/status-badge";
import { accessModeLabels } from "../forms/access-mode-choices";
import { Icon } from "../icon";
import { ProviderLogo } from "../provider-logo";
import { Button } from "../ui/button";
import { Progress } from "../ui/progress";
import { Skeleton } from "../ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../ui/table";

type Group = QueryOutput["accessGroups"]["inspect"];
type Connection = QueryOutput["connections"]["list"][number];

export function GroupConnectionsTable({
  group,
  connections,
  pending,
  onRemove,
}: {
  group: Group;
  connections: Connection[];
  pending: boolean;
  onRemove: (connectionId: string) => void;
}) {
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <Table
        aria-label="Connection grants"
        className="[&_th]:px-4 [&_th]:font-normal [&_th]:text-muted-foreground [&_td]:px-4 [&_td]:py-4"
      >
        <TableHeader>
          <TableRow>
            <TableHead>App</TableHead>
            <TableHead>Access</TableHead>
            <TableHead>Tools enabled</TableHead>
            <TableHead>Blocked tools</TableHead>
            <TableHead>
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {connections.map((connection) => {
            return (
              <ConnectionGrantRow
                key={connection.id}
                group={group}
                connection={connection}
                pending={pending}
                onRemove={onRemove}
              />
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

function ConnectionGrantRow({
  group,
  connection,
  pending,
  onRemove,
}: {
  group: Group;
  connection: Connection;
  pending: boolean;
  onRemove: (connectionId: string) => void;
}) {
  const grant = group.grants.find(
    (item) => item.connectionId === connection.id,
  );
  const inventory = useQuery({
    ...queryOptions.toolPolicies.inventory(group.id, connection.id),
    enabled: !!grant,
  });
  const allowed = inventory.data?.tools.filter(
    (tool) => tool.effective.allowed,
  ).length;
  const blocked = inventory.data?.tools.filter((tool) => tool.blocked) ?? [];
  return (
    <TableRow>
      <TableCell>
        <div className="flex items-center gap-3">
          <ProviderLogo
            providerId={
              connection.catalog?.applied.origin === "bundled"
                ? connection.catalog.applied.providerId
                : undefined
            }
            name={connection.name}
            className="size-8 rounded-lg [&_img]:size-4 [&_svg]:size-4"
          />
          <div>
            <p className="text-sm">{connection.name}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {connection.providerName}
            </p>
          </div>
        </div>
      </TableCell>
      <TableCell>
        <StatusBadge
          tone={
            !grant
              ? "muted"
              : grant.mode === "all"
                ? "success"
                : grant.mode === "read-only"
                  ? "info"
                  : "warning"
          }
          dot={!!grant}
        >
          {grant ? accessModeLabels[grant.mode] : "No access"}
        </StatusBadge>
      </TableCell>
      <TableCell>
        {!grant ? (
          <span className="text-muted-foreground">–</span>
        ) : inventory.error ? (
          <span className="text-xs text-destructive">
            Could not refresh tools
          </span>
        ) : inventory.isPending ? (
          <Skeleton className="h-4 w-20" />
        ) : (
          inventory.data && (
            <div className="flex items-center gap-3">
              <Progress
                value={allowed ?? 0}
                max={Math.max(1, inventory.data.tools.length)}
                aria-label={`${allowed ?? 0} of ${inventory.data.tools.length} observed tools enabled`}
                className="w-20 [&_[data-slot=progress-indicator]]:bg-success"
              />
              <span className="font-mono text-xs text-muted-foreground">
                {allowed}/{inventory.data.tools.length}
              </span>
            </div>
          )
        )}
      </TableCell>
      <TableCell className="max-w-60 whitespace-normal font-mono text-xs text-muted-foreground">
        {!grant ? (
          "Not connected to this group"
        ) : blocked.length ? (
          <div className="flex flex-wrap items-center gap-2">
            <span>{blocked.map((tool) => tool.name).join(", ")}</span>
            <StatusBadge tone="danger" dot={false}>
              blocked
            </StatusBadge>
          </div>
        ) : (
          "–"
        )}
      </TableCell>
      <TableCell className="text-right">
        {grant && (
          <div className="flex items-center justify-end gap-3">
            <Link
              className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
              to="/access-groups/$groupId/connections/$connectionId"
              params={{ groupId: group.id, connectionId: connection.id }}
              aria-label={`Manage ${connection.name} tools`}
            >
              Edit policy
              <Icon name="chevronRight" className="size-3" />
            </Link>
            <Button
              variant="ghost"
              className="text-muted-foreground"
              disabled={pending}
              aria-label={`Remove ${connection.name} grant`}
              onClick={() => onRemove(connection.id)}
            >
              Remove
            </Button>
          </div>
        )}
      </TableCell>
    </TableRow>
  );
}
