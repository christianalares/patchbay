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
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { botTokenCredentials } from './bot-token-credentials.js'
import { requireWorkspaceAccess } from './collaborative-workspaces.js'
import type { ConnectionAuthority } from './connection-authority.js'
import type { createConsumerCoordinator } from './consumer-coordinator.js'
import { restrictedRestoredWorkspaces } from './restore-repairs.js'
import { bot, botConnectionGrant, botToken } from './schema.js'

export { botTokenPrefix } from './bot-token-credentials.js'

export function requireBotManager(authority: ConnectionAuthority) {
  if (!('workspaceId' in authority)) {
    throw new OperationError('WORKSPACE_UNAVAILABLE', 'Workspace not found.')
  }

  authority.assertWorkspace('manage')

  return authority
}

export function requireWorkspaceBot(db: BetterSQLite3Database, workspaceId: string, botId: string) {
  const saved = db
    .select({ id: bot.id, name: bot.name })
    .from(bot)
    .where(and(eq(bot.id, botId), eq(bot.workspaceId, workspaceId)))
    .get()

  if (!saved) {
    throw new OperationError('BOT_UNAVAILABLE', 'Bot not found in this Workspace.')
  }

  return saved
}

export function createWorkspaceBots(
  db: BetterSQLite3Database,
  key: Buffer,
  authorityEpoch: string,
  coordinator: ReturnType<typeof createConsumerCoordinator>,
  assertCommittedWorkspace: () => void,
  publicBotId?: string,
) {
  const tokens = botTokenCredentials(key, authorityEpoch)
  function activeToken(filter: SQL) {
    assertCommittedWorkspace()
    const active = db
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
        ),
      )
      .get()

    return active && !restrictedRestoredWorkspaces(db).has(active.workspaceId) ? active : undefined
  }
  function issue(
    botId: string,
    name: string,
    lifetime: typeof botTokenCreateSchema._output.lifetime,
  ) {
    const record = tokens.issue(botId, name, lifetime)
    db.insert(botToken).values(record).run()

    return { tokenId: record.id }
  }
  function revokeToken(botId: string, tokenId: string) {
    const token = db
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
      .get()

    if (!token) {
      throw new OperationError('BOT_TOKEN_UNAVAILABLE', 'This Bot token is no longer available.')
    }

    return token
  }

  return {
    exists(botId: string) {
      return !!db.select({ id: bot.id }).from(bot).where(eq(bot.id, botId)).get()
    },
    list(authority: ConnectionAuthority) {
      const { workspaceId } = requireBotManager(authority)

      return db
        .select({ id: bot.id, name: bot.name })
        .from(bot)
        .where(eq(bot.workspaceId, workspaceId))
        .orderBy(asc(bot.name), asc(bot.id))
        .all()
    },
    inspect(authority: ConnectionAuthority, input: unknown) {
      const parsed = botIdSchema.safeParse(input)

      if (!parsed.success) {
        throw invalidBot()
      }

      const { workspaceId } = requireBotManager(authority)
      const saved = requireWorkspaceBot(db, workspaceId, parsed.data.botId)
      const tokens = db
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
        .all()

      return { ...saved, tokens }
    },
    create(authority: ConnectionAuthority, input: unknown) {
      const parsed = botCreateSchema.safeParse(input)

      if (!parsed.success) {
        throw invalidBot()
      }

      return coordinator.run(() => {
        const { workspaceId } = requireBotManager(authority)
        const { name } = parsed.data
        const id = randomUUID()
        db.insert(bot).values({ id, workspaceId, name }).run()

        return { id, name }
      })
    },
    update(authority: ConnectionAuthority, input: unknown) {
      const parsed = botUpdateSchema.safeParse(input)

      if (!parsed.success) {
        throw invalidBot()
      }

      return coordinator.run(() =>
        db.transaction(() => {
          const source = requireBotManager(authority)
          const { botId, name, workspaceId } = parsed.data
          const { id } = requireWorkspaceBot(db, source.workspaceId, botId)
          if (workspaceId !== source.workspaceId) {
            requireWorkspaceAccess(db, workspaceId, source.userId, 'manage')
            db.delete(botConnectionGrant).where(eq(botConnectionGrant.botId, id)).run()
            db.update(botToken)
              .set({ revokedAt: Date.now() })
              .where(and(eq(botToken.botId, id), isNull(botToken.revokedAt)))
              .run()
          }
          db.update(bot).set({ name, workspaceId }).where(eq(bot.id, id)).run()

          return { id, name, workspaceId }
        }),
      )
    },
    remove(authority: ConnectionAuthority, input: unknown) {
      const parsed = botIdSchema.safeParse(input)

      if (!parsed.success) {
        throw invalidBot()
      }

      return coordinator.run(() => {
        const { workspaceId } = requireBotManager(authority)
        const { id } = requireWorkspaceBot(db, workspaceId, parsed.data.botId)
        if (id === publicBotId) {
          throw new OperationError(
            'BOT_PUBLIC_INGRESS',
            'Remove this Bot from the public listener configuration before deleting it.',
          )
        }
        db.delete(bot).where(eq(bot.id, id)).run()

        return { deleted: true }
      })
    },
    issue(authority: ConnectionAuthority, input: unknown) {
      const parsed = botTokenCreateSchema.safeParse(input)

      if (!parsed.success) {
        throw invalidBot()
      }

      return coordinator.run(() => {
        const { workspaceId } = requireBotManager(authority)
        const { botId, name, lifetime } = parsed.data
        requireWorkspaceBot(db, workspaceId, botId)

        return issue(botId, name, lifetime)
      })
    },
    rotate(authority: ConnectionAuthority, input: unknown) {
      const parsed = botTokenRotateSchema.safeParse(input)

      if (!parsed.success) {
        throw invalidBot()
      }

      return coordinator.run(() => {
        return db.transaction(() => {
          const { workspaceId } = requireBotManager(authority)
          const { botId, tokenId, lifetime } = parsed.data
          requireWorkspaceBot(db, workspaceId, botId)
          const { name } = revokeToken(botId, tokenId)

          return issue(botId, name, lifetime)
        })
      })
    },
    reveal(authority: ConnectionAuthority, input: unknown) {
      const parsed = botTokenIdSchema.safeParse(input)

      if (!parsed.success) {
        throw invalidBot()
      }

      const { workspaceId } = requireBotManager(authority)
      const { botId, tokenId } = parsed.data
      requireWorkspaceBot(db, workspaceId, botId)
      const saved = db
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
        .get()

      return tokens.reveal(botId, tokenId, saved?.digest)
    },
    revoke(authority: ConnectionAuthority, input: unknown) {
      const parsed = botTokenIdSchema.safeParse(input)

      if (!parsed.success) {
        throw invalidBot()
      }

      return coordinator.run(() => {
        const { workspaceId } = requireBotManager(authority)
        const { botId, tokenId } = parsed.data
        requireWorkspaceBot(db, workspaceId, botId)
        revokeToken(botId, tokenId)

        return { revoked: true }
      })
    },
    deleteRevoked(authority: ConnectionAuthority, input: unknown) {
      const parsed = botTokenIdSchema.safeParse(input)

      if (!parsed.success) {
        throw invalidBot()
      }

      return coordinator.run(() => {
        const { workspaceId } = requireBotManager(authority)
        const { botId, tokenId } = parsed.data
        requireWorkspaceBot(db, workspaceId, botId)
        const result = db
          .delete(botToken)
          .where(
            and(
              eq(botToken.id, tokenId),
              eq(botToken.botId, botId),
              eq(botToken.authorityEpoch, authorityEpoch),
              isNotNull(botToken.revokedAt),
            ),
          )
          .run()

        return deletedRevokedToken(result.changes > 0)
      })
    },
    verifyToken(token: string) {
      const digest = tokens.lookup(token)

      return digest ? activeToken(eq(botToken.digest, digest)) : undefined
    },
    binding(tokenId: string) {
      return activeToken(eq(botToken.id, tokenId))
    },
  }
}

export function invalidBot() {
  return new OperationError('INPUT_INVALID', 'Supply a valid Bot name, token name and lifetime.')
}

export function deletedRevokedToken(deleted: boolean) {
  if (!deleted) {
    throw new OperationError(
      'BOT_TOKEN_UNAVAILABLE',
      'Only existing revoked Bot tokens can be deleted.',
    )
  }

  return { deleted: true }
}
