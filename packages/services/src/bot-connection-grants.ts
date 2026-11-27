import {
  botConnectionGrantSaveSchema,
  botConnectionGrantTargetSchema,
  connectionAccessMatrixSchema,
} from "@patchbay/contracts";
import { OperationError } from "@patchbay/utils";
import { and, asc, eq, type SQLWrapper } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import {
  type ConnectionAuthority,
  requireWorkspaceConnection,
} from "./connection-authority.js";
import {
  assertGrantRevision,
  connectionGrantInventory,
  summarizeGrant,
  summarizeGrantTool,
  updateGrantPolicy,
} from "./connection-grant-policy.js";
import type { createConsumerCoordinator } from "./consumer-coordinator.js";
import { bot, botConnectionGrant, connection } from "./schema.js";
import { requireBotManager, requireWorkspaceBot } from "./workspace-bots.js";

function grantTarget(botId: string | SQLWrapper, connectionId: string) {
  return and(
    eq(botConnectionGrant.botId, botId),
    eq(botConnectionGrant.connectionId, connectionId),
  );
}

function workspaceBotGrants(
  db: BetterSQLite3Database,
  botId: string,
  workspaceId: string,
  connectionId?: string,
) {
  return db
    .select({ grant: botConnectionGrant })
    .from(botConnectionGrant)
    .innerJoin(
      connection,
      and(
        eq(connection.id, botConnectionGrant.connectionId),
        eq(connection.workspaceId, workspaceId),
      ),
    )
    .where(
      connectionId
        ? grantTarget(botId, connectionId)
        : eq(botConnectionGrant.botId, botId),
    );
}

export function currentBotConnectionGrant(
  db: BetterSQLite3Database,
  bot: { botId: string; workspaceId: string },
  connectionId: string,
) {
  return workspaceBotGrants(db, bot.botId, bot.workspaceId, connectionId).get()
    ?.grant;
}

export function botGrantedConnections(
  db: BetterSQLite3Database,
  bot: { botId: string; workspaceId: string },
) {
  return workspaceBotGrants(db, bot.botId, bot.workspaceId)
    .all()
    .map(({ grant }) => ({ id: grant.connectionId }));
}

export function createBotConnectionGrants(
  db: BetterSQLite3Database,
  coordinator: ReturnType<typeof createConsumerCoordinator>,
) {
  function requireGrantTarget(
    authority: ConnectionAuthority,
    args: typeof botConnectionGrantTargetSchema._output,
  ) {
    const workspaceId = requireBotManager(authority);
    requireWorkspaceConnection(db, workspaceId, args.connectionId);
    requireWorkspaceBot(db, workspaceId, args.botId);
    const current = db
      .select()
      .from(botConnectionGrant)
      .where(grantTarget(args.botId, args.connectionId))
      .get();
    assertGrantRevision(current, args.revision);
    return current;
  }

  return {
    matrix(authority: ConnectionAuthority, input: unknown) {
      const parsed = connectionAccessMatrixSchema.safeParse(input);
      if (!parsed.success) {
        throw invalidGrant();
      }
      const { connectionId } = parsed.data;
      const workspaceId = requireBotManager(authority);
      requireWorkspaceConnection(db, workspaceId, connectionId);
      const rows = db
        .select({ id: bot.id, name: bot.name, grant: botConnectionGrant })
        .from(bot)
        .leftJoin(botConnectionGrant, grantTarget(bot.id, connectionId))
        .where(eq(bot.workspaceId, workspaceId))
        .orderBy(asc(bot.name), asc(bot.id))
        .all();
      const { tools, paused, recoveryRequired } = connectionGrantInventory(
        db,
        connectionId,
      );
      return {
        paused,
        recoveryRequired,
        bots: rows.map(({ grant, ...bot }) => ({
          ...bot,
          grant: summarizeGrant(grant, tools, paused || recoveryRequired),
        })),
        tools: tools.map(summarizeGrantTool),
      };
    },
    save(authority: ConnectionAuthority, input: unknown) {
      const parsed = botConnectionGrantSaveSchema.safeParse(input);
      if (!parsed.success) {
        throw invalidGrant();
      }
      const args = parsed.data;
      const { botId, connectionId } = args;
      return coordinator.run(() => {
        return db.transaction(() => {
          const current = requireGrantTarget(authority, args);
          const policy = updateGrantPolicy(db, args, current);
          db.insert(botConnectionGrant)
            .values({ botId, connectionId, ...policy })
            .onConflictDoUpdate({
              target: [
                botConnectionGrant.botId,
                botConnectionGrant.connectionId,
              ],
              set: policy,
            })
            .run();
          return { saved: true };
        });
      });
    },
    remove(authority: ConnectionAuthority, input: unknown) {
      const parsed = botConnectionGrantTargetSchema.safeParse(input);
      if (!parsed.success) {
        throw invalidGrant();
      }
      const { botId, connectionId } = parsed.data;
      return coordinator.run(() => {
        return db.transaction(() => {
          requireGrantTarget(authority, parsed.data);
          db.delete(botConnectionGrant)
            .where(grantTarget(botId, connectionId))
            .run();
          return { removed: true };
        });
      });
    },
  };
}

function invalidGrant() {
  return new OperationError(
    "INPUT_INVALID",
    "Supply a current Bot, access mode and any tool selections.",
  );
}
