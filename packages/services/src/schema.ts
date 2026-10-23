import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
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

export const managementCredential = sqliteTable("management_credential", {
  id: text().primaryKey(),
  digest: text().notNull(),
  ownerId: text("owner_id").notNull(),
  ownerGeneration: integer("owner_generation").notNull(),
  authorityEpoch: text("authority_epoch").notNull(),
  label: text().notNull(),
  createdAt: integer("created_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
  revokedAt: integer("revoked_at"),
  lastUsedAt: integer("last_used_at"),
});

export const connection = sqliteTable("connection", {
  id: text().primaryKey(),
  name: text().notNull(),
  providerName: text("provider_name").notNull(),
  endpoint: text().notNull(),
  network: text().notNull(),
  allowPlaintextCredentials: integer("allow_plaintext_credentials", {
    mode: "boolean",
  }).notNull(),
  protocolVersion: text("protocol_version").notNull(),
  credentialType: text("credential_type").notNull(),
  credentialStatus: text("credential_status").notNull().default("ready"),
  headerName: text("header_name"),
  encryptedCredential: text("encrypted_credential"),
  credentialGeneration: integer("credential_generation").notNull().default(1),
  revision: integer().notNull().default(1),
  targetRevision: integer("target_revision").notNull().default(1),
});

export const connectionTool = sqliteTable("connection_tool", {
  id: text().primaryKey(),
  connectionId: text("connection_id")
    .notNull()
    .references(() => connection.id, { onDelete: "cascade" }),
  name: text().notNull(),
  available: integer({ mode: "boolean" }).notNull(),
  fingerprint: text(),
  reason: text(),
});

export const accessGroup = sqliteTable("access_group", {
  id: text().primaryKey(),
  name: text().notNull(),
  generation: integer().notNull().default(1),
  revision: integer().notNull().default(1),
});

export const accessGroupGrant = sqliteTable(
  "access_group_grant",
  {
    groupId: text("group_id")
      .notNull()
      .references(() => accessGroup.id, { onDelete: "cascade" }),
    connectionId: text("connection_id")
      .notNull()
      .references(() => connection.id, { onDelete: "cascade" }),
    mode: text({ enum: ["all"] }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.groupId, table.connectionId] })],
);
