import { restoredGrantSelectionsSchema } from '@patchbay/contracts'
import type Database from 'better-sqlite3'
import { eq, getTableColumns, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { check, index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { z } from 'zod'
import { restoreFailure, unsupportedSqliteCutover } from './restore-format.js'
import { legacyBotName, legacyBotTokenSuffix, retiredBotTables } from './retired-bot-recovery.js'
import {
  collaborativeMode,
  connection,
  connectionTool,
  type memberConnectionGrant,
  workspace,
} from './schema.js'

// These tables describe supported pre-retirement backups and stopped reviews.
export const bot = sqliteTable(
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

export const botToken = sqliteTable(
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
    createdAt: integer('created_at').notNull(),
    expiresAt: integer('expires_at'),
    revokedAt: integer('revoked_at'),
  },
  (table) => [index('bot_token_bot').on(table.botId)],
)

export const botConnectionGrant = sqliteTable(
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
    selections: text({ mode: 'json' })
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

export function hasLegacySqliteBots(applied: number) {
  return applied >= 35 && applied < 44
}

export function validateLegacySqliteBots(
  database: Database.Database,
  applied: number,
  fromSqlite: boolean,
) {
  if (!hasLegacySqliteBots(applied)) {
    return
  }
  const db = drizzle(database)
  if (
    fromSqlite ||
    !db.select({ singleton: collaborativeMode.singleton }).from(collaborativeMode).get()
  ) {
    for (const table of retiredBotTables) {
      if (database.prepare(`SELECT 1 FROM "${table}" LIMIT 1`).get()) {
        throw fromSqlite ? unsupportedSqliteCutover() : restoreFailure()
      }
    }
    return
  }

  for (const saved of db.select().from(bot).all()) {
    z.uuid().parse(saved.id)
    if (legacyBotName.parse(saved.name) !== saved.name) {
      throw restoreFailure()
    }
  }

  const grantTools = new Map(
    db
      .select({
        id: connectionTool.id,
        connectionId: connectionTool.connectionId,
        observationRevision: connectionTool.observationRevision,
      })
      .from(connectionTool)
      .all()
      .map((tool) => [tool.id, tool]),
  )
  const grants = db
    .select({
      grant: botConnectionGrant,
      botWorkspace: bot.workspaceId,
      connectionWorkspace: connection.workspaceId,
    })
    .from(botConnectionGrant)
    .innerJoin(bot, eq(bot.id, botConnectionGrant.botId))
    .innerJoin(connection, eq(connection.id, botConnectionGrant.connectionId))
    .all()
  for (const { grant, botWorkspace, connectionWorkspace } of grants) {
    z.uuid().parse(grant.revision)
    if (botWorkspace !== connectionWorkspace) {
      throw restoreFailure()
    }
    for (const [toolId, selection] of Object.entries(
      restoredGrantSelectionsSchema.parse(grant.selections),
    )) {
      const tool = grantTools.get(toolId)
      if (
        !tool ||
        tool.connectionId !== grant.connectionId ||
        tool.observationRevision < selection.selectedRevision
      ) {
        throw restoreFailure()
      }
    }
  }

  // The token suffix was added in 0039. The next migration deletes the old
  // generation, so validate those older tokens before either migration runs.
  const { suffix, ...columns } = getTableColumns(botToken)
  const epoch = z.string().regex(/^[a-f0-9]{64}$/)
  const tokens = db
    .select({
      ...columns,
      suffix: applied >= 40 ? suffix : sql<null>`NULL`,
    })
    .from(botToken)
    .all()
  for (const token of tokens) {
    z.uuid().parse(token.id)
    epoch.parse(token.digest)
    epoch.parse(token.authorityEpoch)
    if (applied >= 40) {
      legacyBotTokenSuffix.parse(token.suffix)
    }
    if (
      !token.name.trim() ||
      token.name.length > 100 ||
      (token.expiresAt !== null && token.expiresAt <= token.createdAt)
    ) {
      throw restoreFailure()
    }
  }
}
