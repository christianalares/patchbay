import { createHmac, timingSafeEqual } from "node:crypto";
import { activityListSchema, activityPageSchema } from "@patchbay/contracts";
import { OperationError, tryCatch } from "@patchbay/utils";
import { and, desc, eq, gt, gte, lt, lte, or } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { z } from "zod";
import type { BackupFence } from "./backup-fence.js";
import type { OwnerAuthority } from "./owner.js";
import { toolCallOutcome as calls, installation, owner } from "./schema.js";

export const activityRetentionMs = 30 * 86400_000;
export function pruneActivity(db: BetterSQLite3Database) {
  db.delete(calls)
    .where(lte(calls.startedAt, Date.now() - activityRetentionMs))
    .run();
}
function invalid() {
  return new OperationError(
    "INPUT_INVALID",
    "Use valid Activity filters and a page size of 1–100. Restart pagination if filters or Owner access changed.",
  );
}
const cursorSchema = z.strictObject({
  startedAt: z.number().int(),
  id: z.uuid(),
});

export function createActivityService(
  db: BetterSQLite3Database,
  key: Buffer,
  installationId: string,
  work: BackupFence,
) {
  pruneActivity(db);
  const cursorKey = createHmac("sha256", key)
    .update(`patchbay-activity-v1:${installationId}`)
    .digest();
  return {
    prune() {
      if (work.isPaused()) {
        return;
      }
      pruneActivity(db);
    },
    async list(authority: OwnerAuthority, input: unknown = {}) {
      authority.assert();
      const parsed = activityListSchema.safeParse(input);
      if (!parsed.success) {
        throw invalid();
      }
      const { cursor, ...filters } = parsed.data;
      const ownerState = db.select().from(owner).get();
      const epoch = db.select().from(installation).get()?.authorityEpoch;
      const binding = JSON.stringify([
        filters,
        ownerState?.userId,
        ownerState?.generation,
        epoch,
      ]);
      const sign = (payload: string) => {
        return createHmac("sha256", cursorKey)
          .update(binding)
          .update(payload)
          .digest("base64url");
      };
      let after: z.infer<typeof cursorSchema> | undefined;
      if (cursor) {
        const [error, value] = await tryCatch(() => {
          const parts = cursor.split(".");
          const [payload, signature] = parts;
          if (
            parts.length !== 2 ||
            !payload ||
            !signature ||
            signature.length !== 43 ||
            !timingSafeEqual(Buffer.from(signature), Buffer.from(sign(payload)))
          ) {
            throw invalid();
          }
          return cursorSchema.parse(
            JSON.parse(Buffer.from(payload, "base64url").toString("utf8")),
          );
        });
        if (error) {
          throw invalid();
        }
        after = value;
      }
      // Parsing may yield; recheck live Owner authority before any history read.
      authority.assert();
      if (!work.isPaused()) {
        pruneActivity(db);
      }
      const rows = db
        .select()
        .from(calls)
        .where(
          and(
            gt(calls.startedAt, Date.now() - activityRetentionMs),
            filters.groupId ? eq(calls.groupId, filters.groupId) : undefined,
            filters.authorizationId
              ? eq(calls.authorizationId, filters.authorizationId)
              : undefined,
            filters.connectionId
              ? eq(calls.connectionId, filters.connectionId)
              : undefined,
            filters.toolId ? eq(calls.toolId, filters.toolId) : undefined,
            filters.correlationId
              ? eq(calls.id, filters.correlationId)
              : undefined,
            filters.outcome ? eq(calls.outcome, filters.outcome) : undefined,
            filters.from
              ? gte(calls.startedAt, Date.parse(filters.from))
              : undefined,
            filters.to
              ? lte(calls.startedAt, Date.parse(filters.to))
              : undefined,
            after
              ? or(
                  lt(calls.startedAt, after.startedAt),
                  and(
                    eq(calls.startedAt, after.startedAt),
                    lt(calls.id, after.id),
                  ),
                )
              : undefined,
          ),
        )
        .orderBy(desc(calls.startedAt), desc(calls.id))
        .limit(filters.limit + 1)
        .all();
      const items = rows.slice(0, filters.limit);
      const last = items.at(-1);
      const payload = last
        ? Buffer.from(
            JSON.stringify({ startedAt: last.startedAt, id: last.id }),
          ).toString("base64url")
        : null;
      return activityPageSchema.parse({
        items,
        ...(rows.length > filters.limit && payload
          ? { nextCursor: `${payload}.${sign(payload)}` }
          : {}),
      });
    },
  };
}
