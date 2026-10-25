import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { connectionTool } from "./schema.js";
import type { prepareTools } from "./tool-preparation.js";

export function installToolObservation(
  db: BetterSQLite3Database,
  connectionId: string,
  tools: (Awaited<ReturnType<typeof prepareTools>>[number] & {
    credentialId?: string | null;
  })[],
) {
  return db.transaction((tx) => {
    const names = new Set(tools.map((tool) => tool.name));
    const previous = tx
      .select()
      .from(connectionTool)
      .where(eq(connectionTool.connectionId, connectionId))
      .all();
    for (const old of previous) {
      if (old.available && !names.has(old.name)) {
        tx.update(connectionTool)
          .set({
            available: false,
            definition: null,
            observationRevision: sql`${connectionTool.observationRevision} + 1`,
            reason: "No longer advertised by the upstream.",
          })
          .where(eq(connectionTool.id, old.id))
          .run();
      }
    }
    return tools.map((tool) => {
      const old = previous.find((saved) => saved.name === tool.name);
      const changed =
        old?.fingerprint !== tool.fingerprint ||
        old?.available !== tool.available;
      const record = {
        ...tool,
        credentialId: tool.credentialId ?? null,
        definition: tool.definition ? JSON.stringify(tool.definition) : null,
        id: old?.id ?? randomUUID(),
        connectionId,
        observationRevision:
          (old?.observationRevision ?? 0) + (changed ? 1 : 0),
      };
      tx.insert(connectionTool)
        .values(record)
        .onConflictDoUpdate({ target: connectionTool.id, set: record })
        .run();
      return {
        id: record.id,
        name: record.name,
        available: record.available,
        fingerprint: record.fingerprint,
        reason: record.reason,
      };
    });
  });
}
