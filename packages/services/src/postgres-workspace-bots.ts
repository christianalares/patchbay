import { randomUUID } from 'node:crypto'
import {
  botCreateSchema,
  botIdSchema,
  botTokenCreateSchema,
  botTokenIdSchema,
  botTokenRotateSchema,
} from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import { and, asc, desc, eq, gt, isNull, or, type SQL } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { botTokenCredentials } from './bot-token-credentials.js'
import type { createConsumerCoordinator } from './consumer-coordinator.js'
import type { PostgresWorkspaceAuthority } from './postgres-auth.js'
import type { PostgresDatabase } from './postgres-database.js'
import { postgresWorkspaceReviewed } from './postgres-recovery-state.js'
import { bot, botToken } from './postgres-schema.js'
import { invalidBot } from './workspace-bots.js'

export async function requirePostgresBot(db: NodePgDatabase, workspaceId: string, botId: string) {
  const [saved] = await db
    .select({ id: bot.id, name: bot.name })
    .from(bot)
    .where(and(eq(bot.id, botId), eq(bot.workspaceId, workspaceId)))

  if (!saved) {
    throw new OperationError('BOT_UNAVAILABLE', 'Bot not found in this Workspace.')
  }

  return saved
}

export function createPostgresWorkspaceBots(
  storage: PostgresDatabase,
  key: Buffer,
  authorityEpoch: string,
  coordinator: ReturnType<typeof createConsumerCoordinator>,
) {
  const credentials = botTokenCredentials(key, authorityEpoch)

  function manage<T>(
    authority: PostgresWorkspaceAuthority,
    operation: (db: NodePgDatabase) => Promise<T>,
  ) {
    return coordinator.run(() => {
      return storage.transaction(async (db) => {
        await authority.assertWorkspace('manage')

        return operation(db)
      })
    })
  }

  async function activeToken(db: NodePgDatabase, filter: SQL) {
    const [active] = await db
      .select({
        id: botToken.id,
        botId: bot.id,
        botName: bot.name,
        workspaceId: bot.workspaceId,
        expiresAt: botToken.expiresAt,
      })
      .from(botToken)
      .innerJoin(bot, eq(bot.id, botToken.botId))
      .where(
        and(
          filter,
          eq(botToken.authorityEpoch, authorityEpoch),
          isNull(botToken.revokedAt),
          or(isNull(botToken.expiresAt), gt(botToken.expiresAt, Date.now())),
          postgresWorkspaceReviewed(bot.workspaceId),
        ),
      )

    return active
  }

  async function issue(
    db: NodePgDatabase,
    botId: string,
    name: string,
    lifetime: typeof botTokenCreateSchema._output.lifetime,
  ) {
    const { record, secret } = credentials.issue(botId, name, lifetime)
    await db.insert(botToken).values(record)

    return { tokenId: record.id, secret }
  }

  async function revoke(db: NodePgDatabase, botId: string, tokenId: string) {
    const [token] = await db
      .update(botToken)
      .set({ revokedAt: Date.now() })
      .where(
        and(
          eq(botToken.id, tokenId),
          eq(botToken.botId, botId),
          eq(botToken.authorityEpoch, authorityEpoch),
          isNull(botToken.revokedAt),
        ),
      )
      .returning({ name: botToken.name })

    if (!token) {
      throw new OperationError('BOT_TOKEN_UNAVAILABLE', 'This Bot token is no longer available.')
    }

    return token
  }

  return {
    list(authority: PostgresWorkspaceAuthority) {
      return manage(authority, async (db) => {
        return db
          .select({ id: bot.id, name: bot.name })
          .from(bot)
          .where(eq(bot.workspaceId, authority.workspaceId))
          .orderBy(asc(bot.name), asc(bot.id))
      })
    },
    inspect(authority: PostgresWorkspaceAuthority, input: unknown) {
      const parsed = botIdSchema.safeParse(input)

      if (!parsed.success) {
        throw invalidBot()
      }

      return manage(authority, async (db) => {
        const saved = await requirePostgresBot(db, authority.workspaceId, parsed.data.botId)
        const tokens = await db
          .select({
            id: botToken.id,
            name: botToken.name,
            createdAt: botToken.createdAt,
            expiresAt: botToken.expiresAt,
            revokedAt: botToken.revokedAt,
          })
          .from(botToken)
          .where(and(eq(botToken.botId, saved.id), eq(botToken.authorityEpoch, authorityEpoch)))
          .orderBy(desc(botToken.createdAt), asc(botToken.id))

        return { ...saved, tokens }
      })
    },
    create(authority: PostgresWorkspaceAuthority, input: unknown) {
      const parsed = botCreateSchema.safeParse(input)

      if (!parsed.success) {
        throw invalidBot()
      }

      return manage(authority, async (db) => {
        const id = randomUUID()
        const { name } = parsed.data
        await db.insert(bot).values({ id, workspaceId: authority.workspaceId, name })

        return { id, name }
      })
    },
    issue(authority: PostgresWorkspaceAuthority, input: unknown) {
      const parsed = botTokenCreateSchema.safeParse(input)

      if (!parsed.success) {
        throw invalidBot()
      }

      return manage(authority, async (db) => {
        const { botId, name, lifetime } = parsed.data
        await requirePostgresBot(db, authority.workspaceId, botId)

        return issue(db, botId, name, lifetime)
      })
    },
    rotate(authority: PostgresWorkspaceAuthority, input: unknown) {
      const parsed = botTokenRotateSchema.safeParse(input)

      if (!parsed.success) {
        throw invalidBot()
      }

      return manage(authority, async (db) => {
        const { botId, tokenId, lifetime } = parsed.data
        await requirePostgresBot(db, authority.workspaceId, botId)
        const { name } = await revoke(db, botId, tokenId)

        return issue(db, botId, name, lifetime)
      })
    },
    revoke(authority: PostgresWorkspaceAuthority, input: unknown) {
      const parsed = botTokenIdSchema.safeParse(input)

      if (!parsed.success) {
        throw invalidBot()
      }

      return manage(authority, async (db) => {
        const { botId, tokenId } = parsed.data
        await requirePostgresBot(db, authority.workspaceId, botId)
        await revoke(db, botId, tokenId)

        return { revoked: true }
      })
    },
    verifyToken(token: string) {
      const digest = credentials.lookup(token)

      return digest ? storage.run((db) => activeToken(db, eq(botToken.digest, digest))) : undefined
    },
    binding(tokenId: string) {
      return storage.run((db) => activeToken(db, eq(botToken.id, tokenId)))
    },
  }
}
