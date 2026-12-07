import { sql } from 'drizzle-orm'
import { bigint, check, index, jsonb, pgTable, primaryKey, text } from 'drizzle-orm/pg-core'
import { connection, type memberConnectionGrant, workspace } from './postgres-schema.js'

// These tables describe supported pre-retirement backups and stopped reviews.
export const bot = pgTable(
  'bot',
  {
    id: text().primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    name: text().notNull(),
  },
  (table) => [index('bot_workspace').on(table.workspaceId)],
)

export const botToken = pgTable(
  'bot_token',
  {
    id: text().primaryKey(),
    botId: text('bot_id')
      .notNull()
      .references(() => bot.id, { onDelete: 'cascade' }),
    digest: text().notNull().unique(),
    suffix: text().notNull(),
    authorityEpoch: text('authority_epoch').notNull(),
    name: text().notNull(),
    createdAt: bigint('created_at', { mode: 'number' }).notNull(),
    expiresAt: bigint('expires_at', { mode: 'number' }),
    revokedAt: bigint('revoked_at', { mode: 'number' }),
  },
  (table) => [index('bot_token_bot').on(table.botId)],
)

export const botConnectionGrant = pgTable(
  'bot_connection_grant',
  {
    botId: text('bot_id')
      .notNull()
      .references(() => bot.id, { onDelete: 'cascade' }),
    connectionId: text('connection_id')
      .notNull()
      .references(() => connection.id, { onDelete: 'cascade' }),
    mode: text({ enum: ['all', 'selected', 'read-only'] }).notNull(),
    revision: text().notNull(),
    selections: jsonb()
      .$type<(typeof memberConnectionGrant.$inferSelect)['selections']>()
      .notNull(),
  },
  (table) => {
    return [
      primaryKey({ columns: [table.botId, table.connectionId] }),
      index('bot_connection_grant_connection').on(table.connectionId),
      check('bot_connection_grant_mode', sql`${table.mode} IN ('all', 'selected', 'read-only')`),
    ]
  },
)
