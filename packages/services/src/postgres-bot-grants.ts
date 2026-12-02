import { randomUUID } from 'node:crypto'
import {
  botConnectionGrantSaveSchema,
  botConnectionGrantTargetSchema,
  connectionAccessMatrixSchema,
} from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import { and, asc, eq } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import {
  assertGrantRevision,
  grantSelections,
  policyChanged,
  summarizeGrant,
  summarizeGrantTool,
} from './connection-grant-policy.js'
import type { createConsumerCoordinator } from './consumer-coordinator.js'
import type { PostgresWorkspaceAuthority } from './postgres-auth.js'
import {
  connectionInWorkspace,
  connectionPaused,
  observedTools,
} from './postgres-connection-state.js'
import type { PostgresDatabase } from './postgres-database.js'
import { postgresConnectionRepair } from './postgres-recovery-state.js'
import { bot, botConnectionGrant, connection } from './postgres-schema.js'
import { requirePostgresBot } from './postgres-workspace-bots.js'

export function currentPostgresBotGrants(
  db: NodePgDatabase,
  binding: { botId: string; workspaceId: string },
  connectionId?: string,
) {
  return db
    .select({ grant: botConnectionGrant })
    .from(botConnectionGrant)
    .innerJoin(
      connection,
      and(
        eq(connection.id, botConnectionGrant.connectionId),
        eq(connection.workspaceId, binding.workspaceId),
      ),
    )
    .where(
      and(
        eq(botConnectionGrant.botId, binding.botId),
        connectionId === undefined ? undefined : eq(botConnectionGrant.connectionId, connectionId),
      ),
    )
}

export function createPostgresBotGrants(
  storage: PostgresDatabase,
  coordinator: ReturnType<typeof createConsumerCoordinator>,
) {
  function grantFilter(botId: string, connectionId: string) {
    return and(
      eq(botConnectionGrant.botId, botId),
      eq(botConnectionGrant.connectionId, connectionId),
    )
  }

  async function requireTarget(
    db: NodePgDatabase,
    authority: PostgresWorkspaceAuthority,
    args: typeof botConnectionGrantTargetSchema._output,
  ) {
    await authority.assertWorkspace('manage')
    await connectionInWorkspace(db, authority.workspaceId, args.connectionId)
    await requirePostgresBot(db, authority.workspaceId, args.botId)
    const [grant] = await db
      .select()
      .from(botConnectionGrant)
      .where(grantFilter(args.botId, args.connectionId))
    assertGrantRevision(grant, args.revision)

    return grant
  }

  return {
    matrix(authority: PostgresWorkspaceAuthority, input: unknown) {
      const parsed = connectionAccessMatrixSchema.safeParse(input)

      if (!parsed.success) {
        throw invalidGrant()
      }

      const { connectionId } = parsed.data
      return coordinator.run(() => {
        return storage.transaction(async (db) => {
          await authority.assertWorkspace('manage')
          const saved = await connectionInWorkspace(db, authority.workspaceId, connectionId)
          const rows = await db
            .select({ id: bot.id, name: bot.name, grant: botConnectionGrant })
            .from(bot)
            .leftJoin(
              botConnectionGrant,
              and(
                eq(botConnectionGrant.botId, bot.id),
                eq(botConnectionGrant.connectionId, connectionId),
              ),
            )
            .where(eq(bot.workspaceId, authority.workspaceId))
            .orderBy(asc(bot.name), asc(bot.id))
          const tools = await observedTools(db, connectionId)
          const paused = await connectionPaused(db, saved)
          const repair = await postgresConnectionRepair(db, saved.id)
          const recoveryRequired = repair !== null && repair.state !== 'repaired'

          return {
            paused,
            recoveryRequired,
            bots: rows.map(({ grant, ...subject }) => {
              return { ...subject, grant: summarizeGrant(grant, tools, paused || recoveryRequired) }
            }),
            tools: tools.map(summarizeGrantTool),
          }
        })
      })
    },
    save(authority: PostgresWorkspaceAuthority, input: unknown) {
      const parsed = botConnectionGrantSaveSchema.safeParse(input)

      if (!parsed.success) {
        throw invalidGrant()
      }

      const args = parsed.data
      return coordinator.run(() => {
        return storage.transaction(async (db) => {
          const current = await requireTarget(db, authority, args)
          const tools =
            args.mode === 'selected' && args.changes.length
              ? await observedTools(db, args.connectionId)
              : []
          const selections = grantSelections(args, tools, current)

          if (!selections) {
            throw policyChanged()
          }

          const policy = { mode: args.mode, revision: randomUUID(), selections }
          await db
            .insert(botConnectionGrant)
            .values({ botId: args.botId, connectionId: args.connectionId, ...policy })
            .onConflictDoUpdate({
              target: [botConnectionGrant.botId, botConnectionGrant.connectionId],
              set: policy,
            })

          return { saved: true }
        })
      })
    },
    remove(authority: PostgresWorkspaceAuthority, input: unknown) {
      const parsed = botConnectionGrantTargetSchema.safeParse(input)

      if (!parsed.success) {
        throw invalidGrant()
      }

      const args = parsed.data
      return coordinator.run(() => {
        return storage.transaction(async (db) => {
          await requireTarget(db, authority, args)
          await db.delete(botConnectionGrant).where(grantFilter(args.botId, args.connectionId))

          return { removed: true }
        })
      })
    },
  }
}

function invalidGrant() {
  return new OperationError(
    'INPUT_INVALID',
    'Supply a current Bot, access mode and any tool selections.',
  )
}
