import type { RestoredWorkspacePolicy } from '@patchbay/contracts'
import { bigint, jsonb, pgTable, text } from 'drizzle-orm/pg-core'

// Read projections for authenticated backups and stopped reviews before Bot retirement.
export const bot = pgTable('bot', {
  id: text().notNull(),
  workspaceId: text('workspace_id').notNull(),
  name: text().notNull(),
})

export const botToken = pgTable('bot_token', {
  id: text().notNull(),
  botId: text('bot_id').notNull(),
  digest: text().notNull(),
  suffix: text().notNull(),
  authorityEpoch: text('authority_epoch').notNull(),
  name: text().notNull(),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
  expiresAt: bigint('expires_at', { mode: 'number' }),
  revokedAt: bigint('revoked_at', { mode: 'number' }),
})

export const botConnectionGrant = pgTable('bot_connection_grant', {
  botId: text('bot_id').notNull(),
  connectionId: text('connection_id').notNull(),
  mode: text({ enum: ['all', 'selected', 'read-only'] }).notNull(),
  revision: text().notNull(),
  selections: jsonb().$type<RestoredWorkspacePolicy['grants'][number]['selections']>().notNull(),
})
