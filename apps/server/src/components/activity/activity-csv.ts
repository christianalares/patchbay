import type { ActivityItem } from "./activity-table";

function csvCell(value: string | number | null) {
  const text = String(value ?? "");
  const safe = /^[\s]*[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportActivityPage(items: ActivityItem[]) {
  const rows = [
    [
      "Time",
      "Status",
      "Client",
      "IP address",
      "User-Agent",
      "Connection",
      "Tool",
      "Access Group",
      "Duration (ms)",
      "Code",
      "Correlation ID",
    ],
    ...items.map((item) => {
      return [
        new Date(item.startedAt).toISOString(),
        item.outcome,
        item.clientLabel,
        item.clientIpAddress,
        item.clientUserAgent,
        item.connectionName,
        item.toolName,
        item.groupName,
        item.durationMs,
        item.code,
        item.id,
      ];
    }),
  ];
  const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(
    new Blob([csv], { type: "text/csv;charset=utf-8;" }),
  );
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "patchbay-activity-page.csv";
  anchor.click();
  URL.revokeObjectURL(url);
}
