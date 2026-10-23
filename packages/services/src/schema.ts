import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

export const installation = sqliteTable(
  "installation",
  {
    singleton: integer().primaryKey().default(1),
    installationId: text("installation_id").notNull().unique(),
    createdAt: text("created_at").notNull(),
    keyVerifier: text("key_verifier"),
    authorityEpoch: text("authority_epoch"),
  },
  (table) => {
    return [check("one_installation", sql`${table.singleton} = 1`)];
  },
);

export * from "./auth-schema.js";

export const owner = sqliteTable(
  "owner",
  {
    singleton: integer().primaryKey().default(1),
    userId: text("user_id").notNull().unique(),
    generation: integer().notNull().default(1),
  },
  (table) => [check("one_owner", sql`${table.singleton} = 1`)],
);

export const ownerBootstrap = sqliteTable(
  "owner_bootstrap",
  {
    singleton: integer().primaryKey().default(1),
    digest: text().notNull(),
    expiresAt: integer("expires_at").notNull(),
  },
  (table) => [check("one_owner_bootstrap", sql`${table.singleton} = 1`)],
);

export const ownerAttempt = sqliteTable(
  "owner_attempt",
  {
    id: text().primaryKey(),
    purpose: text().notNull(),
    peer: text().notNull(),
    attemptedAt: integer("attempted_at").notNull(),
  },
  (table) => {
    return [index("owner_attempt_window").on(table.purpose, table.attemptedAt)];
  },
);
