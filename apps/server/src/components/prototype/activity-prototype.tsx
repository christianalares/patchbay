import { useState } from "react";
import { PrototypeActivityFilterForm } from "../forms/prototype-activity-filter-form";
import { Icon } from "../icon";
import { Button } from "../ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../ui/table";
import {
  type ActivityCall,
  filterActivity,
  filterDefaults,
  getGroup,
} from "./dashboard-data";
import {
  ClientLabel,
  MetricCard,
  OutcomeBadge,
  PageHeading,
} from "./dashboard-elements";

export function ActivityTable({
  calls,
  footer,
}: {
  calls: ActivityCall[];
  footer?: boolean;
}) {
  return (
    <div className="prototype-table-surface">
      <Table aria-label="Tool call Activity">
        <TableHeader>
          <TableRow>
            {[
              "Time",
              "Status",
              "Client",
              "App · tool",
              "Access group",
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
        <TableBody>
          {calls.map((item) => {
            return (
              <TableRow key={item.id} data-denied={item.outcome === "Denied"}>
                <TableCell className="font-mono text-muted-foreground">
                  <time dateTime={`2026-10-28T${item.time}+01:00`}>
                    {item.time.slice(0, 8)}
                    <span className="opacity-60">{item.time.slice(8)}</span>
                  </time>
                </TableCell>
                <TableCell>
                  <OutcomeBadge outcome={item.outcome} />
                </TableCell>
                <TableCell>
                  <ClientLabel client={item.client} />
                </TableCell>
                <TableCell className="font-mono">
                  <span className="text-muted-foreground">{item.app} · </span>
                  {item.tool}
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {getGroup(item.group).name}
                </TableCell>
                <TableCell>
                  <span className="flex items-center justify-end gap-3">
                    <span className="min-w-14 text-right font-mono">
                      {item.duration === 30000
                        ? "30.0"
                        : item.duration.toLocaleString("en-US")}
                      <span className="ml-1 text-[10px] text-muted-foreground">
                        {item.duration === 30000 ? "s" : "ms"}
                      </span>
                    </span>
                    <span
                      className="prototype-duration-track"
                      aria-hidden="true"
                    >
                      <span
                        data-outcome={item.outcome}
                        style={{
                          width: `${item.duration === 30000 ? 100 : Math.max(12, Math.min(85, 20 + item.duration / 18))}%`,
                        }}
                      />
                    </span>
                  </span>
                </TableCell>
                <TableCell className="font-mono text-[11px] text-muted-foreground">
                  {item.code || "–"}
                </TableCell>
              </TableRow>
            );
          })}
          {calls.length === 0 && (
            <TableRow>
              <TableCell
                colSpan={7}
                className="h-32 text-center text-muted-foreground"
              >
                No calls match these filters. Try another search or clear the
                filters.
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
      {footer && (
        <div className="prototype-table-footer">
          <span role="status">Showing {calls.length} of 412 calls</span>
          <span>Today · Europe/Stockholm</span>
        </div>
      )}
    </div>
  );
}

function exportCalls(calls: ActivityCall[]) {
  const rows = [
    [
      "Time",
      "Status",
      "Client",
      "App",
      "Tool",
      "Access Group",
      "Duration (ms)",
      "Code",
    ],
    ...calls.map((item) => {
      return [
        item.time,
        item.outcome,
        item.client.name,
        item.app,
        item.tool,
        getGroup(item.group).name,
        String(item.duration),
        item.code,
      ];
    }),
  ];
  const csv = rows
    .map((row) => {
      return row.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(",");
    })
    .join("\r\n");
  const url = URL.createObjectURL(
    new Blob([csv], { type: "text/csv;charset=utf-8;" }),
  );
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "patchbay-activity-draft.csv";
  anchor.click();
  URL.revokeObjectURL(url);
}

export function ActivityPrototype() {
  const [filters, setFilters] = useState(filterDefaults);
  const calls = filterActivity(filters);
  return (
    <>
      <PageHeading
        title="Activity"
        description="Every tool call routed through Patchbay, newest first."
        actions={
          <Button
            variant="outline"
            className="prototype-button"
            onClick={() => exportCalls(calls)}
          >
            <Icon name="download" />
            Export CSV
          </Button>
        }
      />
      <div className="prototype-metrics-grid activity-metrics">
        <MetricCard label="Calls · 24h">
          <strong className="prototype-metric-value">412</strong>
          <span className="text-[10px] text-muted-foreground">
            +18% vs yesterday
          </span>
          <div className="prototype-sparkline" aria-hidden="true">
            {[9, 14, 11, 17, 13, 20, 16, 23, 19, 21, 26, 29].map((height) => {
              return <span key={height} style={{ height }} />;
            })}
          </div>
        </MetricCard>
        <MetricCard label="Denied">
          <span className="prototype-metric-indicator" data-tone="danger" />
          <strong className="prototype-metric-value">9</strong>
          <span className="text-[10px] text-muted-foreground">
            2.2% of calls
          </span>
        </MetricCard>
        <MetricCard label="Errors">
          <span className="prototype-metric-indicator" data-tone="warning" />
          <strong className="prototype-metric-value">4</strong>
          <span className="text-[10px] text-muted-foreground">
            1 rate-limited upstream
          </span>
        </MetricCard>
        <MetricCard label="p95 latency">
          <strong className="prototype-metric-value">1.24</strong>
          <span className="text-[10px] text-muted-foreground">
            s · p50 212 ms
          </span>
        </MetricCard>
      </div>
      <PrototypeActivityFilterForm onChange={setFilters} />
      <ActivityTable calls={calls} footer />
    </>
  );
}
