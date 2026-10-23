import { sql } from "drizzle-orm";
import { check, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const installation = sqliteTable(
  "installation",
  {
    singleton: integer().primaryKey().default(1),
    installationId: text("installation_id").notNull().unique(),
    createdAt: text("created_at").notNull(),
    keyVerifier: text("key_verifier"),
  },
  (table) => {
    return [check("one_installation", sql`${table.singleton} = 1`)];
  },
);
