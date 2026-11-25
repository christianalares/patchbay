import type { QueryOutput } from "../../queries";
import { ClientLabel } from "../dashboard/client-label";
import { StatusBadge } from "../dashboard/status-badge";
import { Icon } from "../icon";
import { Button } from "../ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../ui/collapsible";
import { Progress } from "../ui/progress";
import { ScrollArea } from "../ui/scroll-area";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../ui/table";

export type ActivityItem = QueryOutput["activity"]["list"]["items"][number];
const outcomes = {
  success: { label: "Success", tone: "success" },
  denied: { label: "Denied", tone: "danger" },
  "tool-error": { label: "Tool error", tone: "warning" },
  "provider-error": { label: "Provider error", tone: "warning" },
  cancelled: { label: "Cancelled", tone: "muted" },
  "timed-out": { label: "Timed out", tone: "warning" },
  "unknown-after-dispatch": {
    label: "Unknown after dispatch",
    tone: "warning",
  },
} as const;

export function ActivityTable({ items }: { items: ActivityItem[] }) {
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <Table
        aria-label="Activity calls"
        className="[&_th]:h-10 [&_th]:px-4 [&_th]:text-xs [&_th]:font-normal [&_th]:text-muted-foreground [&_td]:px-4 [&_td]:py-2.5 [&_tbody:not(:last-child)>tr]:border-b"
      >
        <TableHeader>
          <TableRow>
            {[
              "Time",
              "Status",
              "Client",
              "IP address",
              "User-Agent",
              "App · tool",
              "Access Group",
              "Duration",
              "Code",
            ].map((heading) => {
              return (
                <TableHead
                  key={heading}
                  className={heading === "Duration" ? "text-right" : undefined}
                >
                  {heading}
                </TableHead>
              );
            })}
          </TableRow>
        </TableHeader>
        {items.map((item) => {
          const outcome = outcomes[item.outcome];
          return (
            <Collapsible key={item.id} render={<TableBody />}>
              <TableRow
                data-activity-call={item.id}
                className={
                  item.outcome === "denied" ? "bg-destructive/5" : undefined
                }
              >
                <TableCell className="font-mono text-muted-foreground">
                  <time
                    dateTime={new Date(item.startedAt).toISOString()}
                    title={new Date(item.startedAt).toLocaleString()}
                  >
                    {new Date(item.startedAt).toLocaleTimeString([], {
                      hour12: false,
                    })}
                  </time>
                </TableCell>
                <TableCell>
                  <StatusBadge tone={outcome.tone}>{outcome.label}</StatusBadge>
                </TableCell>
                <TableCell>
                  <ClientLabel label={item.clientLabel ?? "Unknown client"} />
                </TableCell>
                <TableCell className="font-mono text-xs text-muted-foreground">
                  {item.clientIpAddress ?? "Unavailable"}
                </TableCell>
                <TableCell
                  className="max-w-56 truncate font-mono text-xs text-muted-foreground"
                  title={item.clientUserAgent ?? undefined}
                >
                  {item.clientUserAgent ?? "Unavailable"}
                </TableCell>
                <TableCell>
                  <CollapsibleTrigger
                    render={
                      <Button
                        variant="ghost"
                        className="h-auto max-w-80 justify-start px-0 font-mono font-normal"
                      />
                    }
                    aria-label={`Details for ${item.toolName ?? "unknown tool"}`}
                  >
                    <span className="truncate">
                      <span className="text-muted-foreground">
                        {item.connectionName ?? "Unknown connection"} ·{" "}
                      </span>
                      {item.toolName ?? "Unknown tool"}
                    </span>
                    <Icon name="chevronRight" className="size-3 shrink-0" />
                  </CollapsibleTrigger>
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {item.groupName ?? "Unknown group"}
                </TableCell>
                <TableCell>
                  <div className="flex items-center justify-end gap-3">
                    <span className="whitespace-nowrap font-mono tabular-nums">
                      {item.durationMs.toLocaleString()}
                      <span className="ml-1 text-[10px] text-muted-foreground">
                        ms
                      </span>
                    </span>
                    <Progress
                      aria-label="Call duration relative to 30 seconds"
                      value={Math.min(100, item.durationMs / 300)}
                      className="hidden w-14 min-w-14 xl:flex"
                    />
                  </div>
                </TableCell>
                <TableCell
                  className="max-w-56 truncate font-mono text-[11px] text-muted-foreground"
                  title={item.code ?? undefined}
                >
                  {item.code ?? "–"}
                </TableCell>
              </TableRow>
              <CollapsibleContent
                render={<TableRow className="bg-muted/20 hover:bg-muted/20" />}
              >
                <TableCell colSpan={9} className="whitespace-normal">
                  <ScrollArea className="max-w-full">
                    <div className="space-y-3 py-3">
                      <h3 className="text-xs font-semibold">
                        Call diagnostics
                      </h3>
                      <dl className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
                        {[
                          ["Correlation ID", item.id],
                          ["Access Group ID", item.groupId],
                          ["Client Authorization ID", item.authorizationId],
                          ["IP address", item.clientIpAddress],
                          ["User-Agent", item.clientUserAgent],
                          ["Connection ID", item.connectionId],
                          ["Tool ID", item.toolId],
                          ["Outcome", item.outcome],
                        ].map(([label, value]) => {
                          return (
                            <div key={label}>
                              <dt className="mb-1 text-muted-foreground">
                                {label}
                              </dt>
                              <dd className="break-all font-mono">
                                {value ?? "Unavailable"}
                              </dd>
                            </div>
                          );
                        })}
                      </dl>
                      <p className="text-muted-foreground">
                        Client labels and User-Agent are supplied by clients. IP
                        address comes from the connection or a configured
                        trusted proxy. Names reflect the time of the call.
                        Request and response contents are not recorded.
                      </p>
                      {item.mayHaveExecuted && (
                        <p className="font-medium text-warning">
                          This call may have executed. Inspect provider state
                          before retrying.
                        </p>
                      )}
                    </div>
                  </ScrollArea>
                </TableCell>
              </CollapsibleContent>
            </Collapsible>
          );
        })}
      </Table>
    </div>
  );
}
