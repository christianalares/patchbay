import { parseArgs } from "node:util";
import { activityListSchema, activityPageSchema } from "@patchbay/contracts";
import { OperationError } from "@patchbay/utils";
import { managementClient, targetOptions } from "./management-client.js";

export async function activityCommand(args: string[]) {
  const [operation, ...flags] = args;
  const { values } = parseArgs({
    args: flags,
    options: {
      ...targetOptions,
      "group-id": { type: "string" },
      "authorization-id": { type: "string" },
      "connection-id": { type: "string" },
      "tool-id": { type: "string" },
      "correlation-id": { type: "string" },
      outcome: { type: "string" },
      from: { type: "string" },
      to: { type: "string" },
      limit: { type: "string" },
      cursor: { type: "string" },
      json: { type: "boolean" },
    },
  });
  if (operation !== "list") {
    throw new OperationError(
      "COMMAND_INVALID",
      "Use activity list with authenticated management and optional Activity filters. Run --help for supported options.",
    );
  }
  const parsed = activityListSchema.safeParse({
    groupId: values["group-id"],
    authorizationId: values["authorization-id"],
    connectionId: values["connection-id"],
    toolId: values["tool-id"],
    correlationId: values["correlation-id"],
    outcome: values.outcome,
    from: values.from,
    to: values.to,
    limit: values.limit,
    cursor: values.cursor,
  });
  if (!parsed.success) {
    throw new OperationError(
      "INPUT_INVALID",
      "Use valid Activity IDs/outcomes, UTC ISO times (--from/--to), a start at or before the end, and --limit 1–100. Keep filters unchanged with --cursor.",
    );
  }
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(parsed.data)) {
    if (value !== undefined) {
      params.set(key, String(value));
    }
  }
  const client = await managementClient(values);
  const result = await client.request(`activity?${params}`);
  const page = activityPageSchema.safeParse(result);
  if (!page.success) {
    throw new OperationError(
      "TARGET_INVALID",
      "Target returned invalid Activity metadata. Check the server version.",
    );
  }
  if (values.json) {
    process.stdout.write(`${JSON.stringify(page.data)}\n`);
    return;
  }
  for (const item of page.data.items) {
    process.stdout.write(
      `${new Date(item.startedAt).toISOString()} ${item.outcome} ${item.durationMs}ms\n  Group ${JSON.stringify(item.groupName)} (${item.groupId}); client ${JSON.stringify(item.clientLabel)} (${item.authorizationId})\n  IP ${JSON.stringify(item.clientIpAddress)}; User-Agent ${JSON.stringify(item.clientUserAgent)}\n  Connection ${JSON.stringify(item.connectionName)} (${item.connectionId}); tool ${JSON.stringify(item.toolName)} (${item.toolId})\n  Correlation ${item.id}${item.code ? `; ${item.code}` : ""}${item.mayHaveExecuted ? "; may have executed — inspect provider state before retrying" : ""}\n`,
    );
  }
  if (page.data.items.length === 0) {
    process.stdout.write(
      "No Activity matches these filters in the last 30 days.\n",
    );
  }
  if (page.data.nextCursor) {
    process.stdout.write(`Next cursor: ${page.data.nextCursor}\n`);
  }
}
