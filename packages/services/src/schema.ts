import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { collaborativeMember, workspace } from "./collaborative-schema.js";

export const installation = sqliteTable(
  "installation",
  {
    singleton: integer().primaryKey().default(1),
    installationId: text("installation_id").notNull().unique(),
    createdAt: text("created_at").notNull(),
    keyVerifier: text("key_verifier"),
    authorityEpoch: text("authority_epoch"),
    recoveryOrigin: text("recovery_origin"),
  },
  (table) => {
    return [check("one_installation", sql`${table.singleton} = 1`)];
  },
);

export * from "./auth-schema.js";
export * from "./collaborative-schema.js";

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

export type WorkspaceCredentialProvenance = {
  connectionId: string;
  scopeId: string | null;
  generation: number;
  memberId: string;
  userId: string;
  provider: { issuer?: string; resource?: string; subject?: string };
} & (
  | { authority: "member" }
  | {
      authority: "team";
      attestation: { endpoint: string; resource: string; independent: true };
    }
);

export type SavedCredentialScope = {
  id: string;
  label: string;
  credentialType: "bearer" | "header";
  headerName: string | null;
  encryptedCredential: string;
  credentialGeneration: number;
  credentialRevision: number;
  credentialStatus: "ready" | "reauth-required";
  provenance?: WorkspaceCredentialProvenance;
};

export const connection = sqliteTable(
  "connection",
  {
    adapter: text().notNull().default("remote-mcp"),
    securityScheme: text("security_scheme").notNull().default(""),
    securitySelections: text("security_selections", { mode: "json" })
      .$type<Record<string, string>>()
      .notNull()
      .default({}),
    openapiDocument: text("openapi_document"),
    id: text().primaryKey(),
    workspaceId: text("workspace_id").references(() => workspace.id),
    name: text().notNull(),
    shortcutName: text("shortcut_name").notNull(),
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
    workspaceCredentialProvenance: text("workspace_credential_provenance", {
      mode: "json",
    }).$type<WorkspaceCredentialProvenance>(),
    workspaceCredentialPaused: integer("workspace_credential_paused", {
      mode: "boolean",
    })
      .notNull()
      .default(false),
    credentialGeneration: integer("credential_generation").notNull().default(1),
    credentialRevision: integer("credential_revision").notNull().default(1),
    oauthRefreshPending: integer("oauth_refresh_pending", { mode: "boolean" })
      .notNull()
      .default(false),
    oauthBinding: text("oauth_binding", { mode: "json" }).$type<{
      issuer: string;
      appId: string;
      resource: string;
    }>(),
    revision: integer().notNull().default(1),
    targetRevision: integer("target_revision").notNull().default(1),
    sourceIdentity: text("source_identity"),
    credentialScopes: text("credential_scopes", { mode: "json" })
      .$type<SavedCredentialScope[]>()
      .notNull()
      .default([]),
  },
  (table) => {
    return [
      uniqueIndex("connection_shortcut_name_unique")
        .on(table.shortcutName)
        .where(sql`${table.workspaceId} is null`),
      uniqueIndex("workspace_connection_shortcut_name_unique")
        .on(table.workspaceId, table.shortcutName)
        .where(sql`${table.workspaceId} is not null`),
      uniqueIndex("shared_connection_shortcut_name_unique")
        .on(table.shortcutName)
        .where(
          sql`${table.workspaceId} is not null and ${table.shortcutName} not glob 'pbc-personal-*'`,
        ),
    ];
  },
);

export const connectionTool = sqliteTable("connection_tool", {
  credentialId: text("credential_id"),
  id: text().primaryKey(),
  connectionId: text("connection_id")
    .notNull()
    .references(() => connection.id, { onDelete: "cascade" }),
  name: text().notNull(),
  available: integer({ mode: "boolean" }).notNull(),
  fingerprint: text(),
  reason: text(),
  definition: text(),
  observationRevision: integer("observation_revision").notNull().default(1),
  ownerClassification: text("owner_classification", {
    enum: ["unknown", "read-only", "mutating"],
  })
    .notNull()
    .default("unknown"),
  classificationFingerprint: text("classification_fingerprint"),
  classificationObservationRevision: integer(
    "classification_observation_revision",
  ),
  classificationRevision: integer("classification_revision")
    .notNull()
    .default(1),
});

export const memberConnectionGrant = sqliteTable(
  "member_connection_grant",
  {
    memberId: text("member_id")
      .notNull()
      .references(() => collaborativeMember.id, { onDelete: "cascade" }),
    connectionId: text("connection_id")
      .notNull()
      .references(() => connection.id, { onDelete: "cascade" }),
    mode: text({ enum: ["all", "selected", "read-only"] }).notNull(),
    revision: text().notNull(),
    selections: text({ mode: "json" })
      .$type<
        Record<
          string,
          { selectedFingerprint: string; selectedRevision: number }
        >
      >()
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.memberId, table.connectionId] }),
    index("member_connection_grant_connection").on(table.connectionId),
    check(
      "member_connection_grant_mode",
      sql`${table.mode} IN ('all', 'selected', 'read-only')`,
    ),
  ],
);

export const bot = sqliteTable(
  "bot",
  {
    id: text().primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    name: text().notNull(),
  },
  (table) => [index("bot_workspace").on(table.workspaceId)],
);

export const botToken = sqliteTable(
  "bot_token",
  {
    id: text().primaryKey(),
    botId: text("bot_id")
      .notNull()
      .references(() => bot.id, { onDelete: "cascade" }),
    digest: text().notNull().unique(),
    authorityEpoch: text("authority_epoch").notNull(),
    name: text().notNull(),
    createdAt: integer("created_at").notNull(),
    expiresAt: integer("expires_at"),
    revokedAt: integer("revoked_at"),
  },
  (table) => [index("bot_token_bot").on(table.botId)],
);

export const botConnectionGrant = sqliteTable(
  "bot_connection_grant",
  {
    botId: text("bot_id")
      .notNull()
      .references(() => bot.id, { onDelete: "cascade" }),
    connectionId: text("connection_id")
      .notNull()
      .references(() => connection.id, { onDelete: "cascade" }),
    mode: text({ enum: ["all", "selected", "read-only"] }).notNull(),
    revision: text().notNull(),
    selections: text({ mode: "json" })
      .$type<(typeof memberConnectionGrant.$inferSelect)["selections"]>()
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.botId, table.connectionId] }),
    index("bot_connection_grant_connection").on(table.connectionId),
    check(
      "bot_connection_grant_mode",
      sql`${table.mode} IN ('all', 'selected', 'read-only')`,
    ),
  ],
);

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
    mode: text({ enum: ["all", "selected", "read-only"] }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.groupId, table.connectionId] })],
);

export const consumerEnrollment = sqliteTable("consumer_enrollment", {
  groupId: text("group_id")
    .primaryKey()
    .references(() => accessGroup.id, { onDelete: "cascade" }),
  generation: integer().notNull(),
  epoch: text().notNull(),
  digest: text().notNull(),
  encryptedPassword: text("encrypted_password").notNull(),
});

export const clientAuthorization = sqliteTable("client_authorization", {
  id: text().primaryKey(),
  groupId: text("group_id").notNull(),
  generation: integer().notNull(),
  epoch: text().notNull(),
  clientId: text("client_id").notNull(),
  resource: text().notNull(),
  label: text().notNull(),
  createdAt: integer("created_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
  revokedAt: integer("revoked_at"),
});

export const consumerRecord = sqliteTable(
  "consumer_record",
  {
    id: text().primaryKey(),
    model: text().notNull(),
    payload: text().notNull(),
    expiresAt: integer("expires_at"),
    consumedAt: integer("consumed_at"),
    grantId: text("grant_id"),
    uid: text(),
  },
  (table) => {
    return [
      index("consumer_record_grant").on(table.grantId),
      index("consumer_record_uid").on(table.model, table.uid),
    ];
  },
);

export const consumerAttempt = sqliteTable(
  "consumer_attempt",
  {
    id: text().primaryKey(),
    purpose: text().notNull(),
    peer: text().notNull(),
    groupId: text("group_id"),
    attemptedAt: integer("attempted_at").notNull(),
  },
  (table) => {
    return [
      index("consumer_attempt_window").on(table.purpose, table.attemptedAt),
    ];
  },
);

export const toolCallOutcome = sqliteTable(
  "tool_call_outcome",
  {
    id: text().primaryKey(),
    startedAt: integer("started_at").notNull(),
    groupId: text("group_id").notNull(),
    authorizationId: text("authorization_id").notNull(),
    groupName: text("group_name"),
    clientLabel: text("client_label"),
    clientIpAddress: text("client_ip_address"),
    clientUserAgent: text("client_user_agent"),
    connectionId: text("connection_id"),
    connectionName: text("connection_name"),
    toolId: text("tool_id"),
    toolName: text("tool_name"),
    outcome: text().notNull(),
    code: text(),
    durationMs: integer("duration_ms").notNull(),
    mayHaveExecuted: integer("may_have_executed", {
      mode: "boolean",
    }).notNull(),
  },
  (table) => [index("tool_call_outcome_time").on(table.startedAt)],
);

export const toolPolicy = sqliteTable(
  "tool_policy",
  {
    groupId: text("group_id")
      .notNull()
      .references(() => accessGroup.id, { onDelete: "cascade" }),
    toolId: text("tool_id")
      .notNull()
      .references(() => connectionTool.id, { onDelete: "cascade" }),
    blocked: integer({ mode: "boolean" }).notNull().default(false),
    selectedFingerprint: text("selected_fingerprint"),
    selectedRevision: integer("selected_revision"),
  },
  (table) => [primaryKey({ columns: [table.groupId, table.toolId] })],
);

export const upstreamOAuthSetup = sqliteTable("upstream_oauth_setup", {
  connectionId: text("connection_id")
    .primaryKey()
    .references(() => connection.id, { onDelete: "cascade" }),
  generation: integer().notNull(),
  issuer: text().notNull(),
  appId: text("app_id").notNull(),
  resource: text().notNull(),
  encrypted: text().notNull(),
});
export const upstreamOAuthAttempt = sqliteTable("upstream_oauth_attempt", {
  catalogUpdateId: text("catalog_update_id"),
  id: text().primaryKey(),
  connectionId: text("connection_id")
    .notNull()
    .references(() => connection.id, { onDelete: "cascade" }),
  connectionRevision: integer("connection_revision").notNull(),
  credentialGeneration: integer("credential_generation"),
  setupGeneration: integer("setup_generation").notNull(),
  issuer: text().notNull(),
  appId: text("app_id").notNull(),
  resource: text().notNull(),
  workspaceId: text("workspace_id").references(() => workspace.id),
  ownerId: text("owner_id").notNull(),
  ownerGeneration: integer("owner_generation").notNull(),
  sessionId: text("session_id").notNull(),
  authorityEpoch: text("authority_epoch").notNull(),
  stateDigest: text("state_digest").notNull().unique(),
  flowDigest: text("flow_digest").notNull(),
  bindingId: text("binding_id").notNull(),
  expiresAt: integer("expires_at").notNull(),
  status: text().notNull(),
  encrypted: text().notNull(),
});

export const catalogState = sqliteTable("catalog_state", {
  singleton: integer().primaryKey().default(1),
  value: text({ mode: "json" })
    .$type<import("./catalog-state.js").CatalogState>()
    .notNull(),
});
export const upstreamOAuthApp = sqliteTable("upstream_oauth_app", {
  appId: text("app_id").primaryKey(),
  clientId: text("client_id").notNull(),
  revision: integer().notNull().default(1),
});

export const connectionCatalog = sqliteTable("connection_catalog", {
  connectionId: text("connection_id")
    .primaryKey()
    .references(() => connection.id, { onDelete: "cascade" }),
  snapshot: text({ mode: "json" })
    .$type<import("./catalog-state.js").CatalogPin>()
    .notNull(),
});

export const connectionUpdate = sqliteTable("connection_update", {
  id: text().primaryKey(),
  connectionId: text("connection_id")
    .notNull()
    .references(() => connection.id, { onDelete: "cascade" }),
  connectionRevision: integer("connection_revision").notNull(),
  authorityBinding: text("authority_binding").notNull(),
  expiresAt: integer("expires_at").notNull(),
  encrypted: text().notNull(),
});

export const restoreState = sqliteTable("restore_state", {
  singleton: integer().primaryKey().default(1),
  value: text({ mode: "json" })
    .$type<import("@patchbay/contracts").RestoreReport>()
    .notNull(),
});

export const restoreHistory = sqliteTable("restore_history", {
  id: text().primaryKey(),
  category: text().notNull(),
  restoredAt: integer("restored_at").notNull(),
  value: text().notNull(),
});
