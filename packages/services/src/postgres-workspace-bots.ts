import { randomUUID } from 'node:crypto'
import {
  botCreateSchema,
  botIdSchema,
  botTokenCreateSchema,
  botTokenIdSchema,
  botTokenRotateSchema,
  botUpdateSchema,
} from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import { and, asc, desc, eq, gt, isNotNull, isNull, or, type SQL } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { botTokenCredentials } from './bot-token-credentials.js'
import type { createConsumerCoordinator } from './consumer-coordinator.js'
import { type PostgresWorkspaceAuthority, requireWorkspaceAccess } from './postgres-auth.js'
import type { PostgresDatabase } from './postgres-database.js'
import { postgresWorkspaceReviewed } from './postgres-recovery-state.js'
import { bot, botConnectionGrant, botToken } from './postgres-schema.js'
import { deletedRevokedToken, invalidBot } from './workspace-bots.js'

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
    const record = credentials.issue(botId, name, lifetime)
    await db.insert(botToken).values(record)

    return { tokenId: record.id }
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
            suffix: botToken.suffix,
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
    update(authority: PostgresWorkspaceAuthority, input: unknown) {
      const parsed = botUpdateSchema.safeParse(input)

      if (!parsed.success) {
        throw invalidBot()
      }

      return manage(authority, async (db) => {
        const { botId, name, workspaceId } = parsed.data
        const { id } = await requirePostgresBot(db, authority.workspaceId, botId)
        if (workspaceId !== authority.workspaceId) {
          await requireWorkspaceAccess(storage, workspaceId, authority.userId, 'manage')
          await db.delete(botConnectionGrant).where(eq(botConnectionGrant.botId, id))
          await db
            .update(botToken)
            .set({ revokedAt: Date.now() })
            .where(and(eq(botToken.botId, id), isNull(botToken.revokedAt)))
        }
        await db.update(bot).set({ name, workspaceId }).where(eq(bot.id, id))

        return { id, name, workspaceId }
      })
    },
    remove(authority: PostgresWorkspaceAuthority, input: unknown) {
      const parsed = botIdSchema.safeParse(input)

      if (!parsed.success) {
        throw invalidBot()
      }

      return manage(authority, async (db) => {
        const { id } = await requirePostgresBot(db, authority.workspaceId, parsed.data.botId)
        await db.delete(bot).where(eq(bot.id, id))

        return { deleted: true }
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
    reveal(authority: PostgresWorkspaceAuthority, input: unknown) {
      const parsed = botTokenIdSchema.safeParse(input)

      if (!parsed.success) {
        throw invalidBot()
      }

      return storage.transaction(async (db) => {
        await authority.assertWorkspace('manage')
        const { botId, tokenId } = parsed.data
        await requirePostgresBot(db, authority.workspaceId, botId)
        const [saved] = await db
          .select({ digest: botToken.digest })
          .from(botToken)
          .where(
            and(
              eq(botToken.id, tokenId),
              eq(botToken.botId, botId),
              eq(botToken.authorityEpoch, authorityEpoch),
              isNull(botToken.revokedAt),
            ),
          )

        return credentials.reveal(botId, tokenId, saved?.digest)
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
    deleteRevoked(authority: PostgresWorkspaceAuthority, input: unknown) {
      const parsed = botTokenIdSchema.safeParse(input)

      if (!parsed.success) {
        throw invalidBot()
      }

      return manage(authority, async (db) => {
        const { botId, tokenId } = parsed.data
        await requirePostgresBot(db, authority.workspaceId, botId)
        const [deleted] = await db
          .delete(botToken)
          .where(
            and(
              eq(botToken.id, tokenId),
              eq(botToken.botId, botId),
              eq(botToken.authorityEpoch, authorityEpoch),
              isNotNull(botToken.revokedAt),
            ),
          )
          .returning({ id: botToken.id })

        return deletedRevokedToken(deleted !== undefined)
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
