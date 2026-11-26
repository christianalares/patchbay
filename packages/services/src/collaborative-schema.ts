import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const collaborativeUser = sqliteTable("collaborative_user", {
  id: text().primaryKey(),
  name: text().notNull(),
  email: text().notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" }).notNull(),
  image: text(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

export const collaborativeAccount = sqliteTable(
  "collaborative_account",
  {
    id: text().primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => collaborativeUser.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: integer("access_token_expires_at", {
      mode: "timestamp_ms",
    }),
    refreshTokenExpiresAt: integer("refresh_token_expires_at", {
      mode: "timestamp_ms",
    }),
    scope: text(),
    password: text(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    uniqueIndex("collaborative_provider_identity").on(
      table.providerId,
      table.accountId,
    ),
    index("collaborative_account_user").on(table.userId),
  ],
);

export const collaborativeVerification = sqliteTable(
  "collaborative_verification",
  {
    id: text().primaryKey(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    index("collaborative_verification_identifier").on(table.identifier),
  ],
);

export const collaborativeMode = sqliteTable(
  "collaborative_mode",
  {
    singleton: integer().primaryKey().default(1),
    publicSignup: integer("public_signup", { mode: "boolean" })
      .notNull()
      .default(false),
  },
  (table) => [check("one_collaborative_mode", sql`${table.singleton} = 1`)],
);

export const installationOperator = sqliteTable(
  "installation_operator",
  {
    singleton: integer().primaryKey().default(1),
    userId: text("user_id")
      .notNull()
      .references(() => collaborativeUser.id),
    generation: integer().notNull(),
  },
  (table) => [check("one_installation_operator", sql`${table.singleton} = 1`)],
);

export const operatorSetupProof = sqliteTable(
  "operator_setup_proof",
  {
    singleton: integer().primaryKey().default(1),
    digest: text().notNull(),
    expiresAt: integer("expires_at").notNull(),
    generation: integer().notNull(),
  },
  (table) => [check("one_operator_setup_proof", sql`${table.singleton} = 1`)],
);

export const operatorSetupContinuation = sqliteTable(
  "operator_setup_continuation",
  {
    id: text().primaryKey(),
    browserDigest: text("browser_digest").notNull().unique(),
    proofDigest: text("proof_digest").notNull(),
    generation: integer().notNull(),
  },
);

export const collaborativeSession = sqliteTable(
  "collaborative_session",
  {
    id: text().primaryKey(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    token: text().notNull().unique(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => collaborativeUser.id, { onDelete: "cascade" }),
    setupContinuationId: text("setup_continuation_id").references(
      () => operatorSetupContinuation.id,
      { onDelete: "set null" },
    ),
  },
  (table) => [index("collaborative_session_user").on(table.userId)],
);

export const workspace = sqliteTable("workspace", {
  id: text().primaryKey(),
  personalOwnerId: text("personal_owner_id")
    .notNull()
    .unique()
    .references(() => collaborativeUser.id),
});
