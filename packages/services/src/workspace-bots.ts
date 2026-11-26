import { createHmac, randomBytes, randomUUID } from "node:crypto";
import {
  botCreateSchema,
  botIdSchema,
  botTokenCreateSchema,
  botTokenIdSchema,
  botTokenRotateSchema,
} from "@patchbay/contracts";
import { OperationError } from "@patchbay/utils";
import { and, asc, desc, eq, gt, isNull, or, type SQL } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type { ConnectionAuthority } from "./connection-authority.js";
import type { createConsumerCoordinator } from "./consumer-coordinator.js";
import { restrictedRestoredWorkspaces } from "./restore-repairs.js";
import { bot, botToken } from "./schema.js";

export const botTokenPrefix = "pb_bot_";
const tokenSecretPattern = /^[A-Za-z0-9_-]{43}$/;
const dayMs = 86_400_000;

export function requireBotManager(authority: ConnectionAuthority) {
  if (!("workspaceId" in authority)) {
    throw new OperationError("WORKSPACE_UNAVAILABLE", "Workspace not found.");
  }
  authority.assertWorkspace("manage");
  return authority.workspaceId;
}

export function requireWorkspaceBot(
  db: BetterSQLite3Database,
  workspaceId: string,
  botId: string,
) {
  const saved = db
    .select({ id: bot.id, name: bot.name })
    .from(bot)
    .where(and(eq(bot.id, botId), eq(bot.workspaceId, workspaceId)))
    .get();
  if (!saved) {
    throw new OperationError(
      "BOT_UNAVAILABLE",
      "Bot not found in this Workspace.",
    );
  }
  return saved;
}

export function createWorkspaceBots(
  db: BetterSQLite3Database,
  key: Buffer,
  authorityEpoch: string,
  coordinator: ReturnType<typeof createConsumerCoordinator>,
  assertCommittedWorkspace: () => void,
) {
  const digestKey = createHmac("sha256", key)
    .update(`patchbay-bot-token-v1:${authorityEpoch}`)
    .digest();
  function digest(token: string) {
    return createHmac("sha256", digestKey).update(token).digest("hex");
  }
  function activeToken(filter: SQL) {
    assertCommittedWorkspace();
    const active = db
      .select({
        id: botToken.id,
        botId: bot.id,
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
      .get();
    return active && !restrictedRestoredWorkspaces(db).has(active.workspaceId)
      ? active
      : undefined;
  }
  function issue(
    botId: string,
    name: string,
    lifetime: typeof botTokenCreateSchema._output.lifetime,
  ) {
    const secret = botTokenPrefix + randomBytes(32).toString("base64url");
    const now = Date.now();
    const tokenId = randomUUID();
    db.insert(botToken)
      .values({
        id: tokenId,
        botId,
        authorityEpoch,
        name,
        digest: digest(secret),
        createdAt: now,
        expiresAt: lifetime === "never" ? null : now + Number(lifetime) * dayMs,
      })
      .run();
    return { tokenId, secret };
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
      .get();
    if (!token) {
      throw new OperationError(
        "BOT_TOKEN_UNAVAILABLE",
        "This Bot token is no longer available.",
      );
    }
    return token;
  }

  return {
    exists(botId: string) {
      return !!db
        .select({ id: bot.id })
        .from(bot)
        .where(eq(bot.id, botId))
        .get();
    },
    list(authority: ConnectionAuthority) {
      const workspaceId = requireBotManager(authority);
      return db
        .select({ id: bot.id, name: bot.name })
        .from(bot)
        .where(eq(bot.workspaceId, workspaceId))
        .orderBy(asc(bot.name), asc(bot.id))
        .all();
    },
    inspect(authority: ConnectionAuthority, input: unknown) {
      const parsed = botIdSchema.safeParse(input);
      if (!parsed.success) {
        throw invalidBot();
      }
      const workspaceId = requireBotManager(authority);
      const saved = requireWorkspaceBot(db, workspaceId, parsed.data.botId);
      const tokens = db
        .select({
          id: botToken.id,
          name: botToken.name,
          createdAt: botToken.createdAt,
          expiresAt: botToken.expiresAt,
          revokedAt: botToken.revokedAt,
        })
        .from(botToken)
        .where(
          and(
            eq(botToken.botId, saved.id),
            eq(botToken.authorityEpoch, authorityEpoch),
          ),
        )
        .orderBy(desc(botToken.createdAt), asc(botToken.id))
        .all();
      return { ...saved, tokens };
    },
    create(authority: ConnectionAuthority, input: unknown) {
      const parsed = botCreateSchema.safeParse(input);
      if (!parsed.success) {
        throw invalidBot();
      }
      return coordinator.run(() => {
        const workspaceId = requireBotManager(authority);
        const { name } = parsed.data;
        const id = randomUUID();
        db.insert(bot).values({ id, workspaceId, name }).run();
        return { id, name };
      });
    },
    issue(authority: ConnectionAuthority, input: unknown) {
      const parsed = botTokenCreateSchema.safeParse(input);
      if (!parsed.success) {
        throw invalidBot();
      }
      return coordinator.run(() => {
        const workspaceId = requireBotManager(authority);
        const { botId, name, lifetime } = parsed.data;
        requireWorkspaceBot(db, workspaceId, botId);
        return issue(botId, name, lifetime);
      });
    },
    rotate(authority: ConnectionAuthority, input: unknown) {
      const parsed = botTokenRotateSchema.safeParse(input);
      if (!parsed.success) {
        throw invalidBot();
      }
      return coordinator.run(() => {
        return db.transaction(() => {
          const workspaceId = requireBotManager(authority);
          const { botId, tokenId, lifetime } = parsed.data;
          requireWorkspaceBot(db, workspaceId, botId);
          const { name } = revokeToken(botId, tokenId);
          return issue(botId, name, lifetime);
        });
      });
    },
    revoke(authority: ConnectionAuthority, input: unknown) {
      const parsed = botTokenIdSchema.safeParse(input);
      if (!parsed.success) {
        throw invalidBot();
      }
      return coordinator.run(() => {
        const workspaceId = requireBotManager(authority);
        const { botId, tokenId } = parsed.data;
        requireWorkspaceBot(db, workspaceId, botId);
        revokeToken(botId, tokenId);
        return { revoked: true };
      });
    },
    verifyToken(token: string) {
      return token.startsWith(botTokenPrefix) &&
        tokenSecretPattern.test(token.slice(botTokenPrefix.length))
        ? activeToken(eq(botToken.digest, digest(token)))
        : undefined;
    },
    binding(tokenId: string) {
      return activeToken(eq(botToken.id, tokenId));
    },
  };
}

function invalidBot() {
  return new OperationError(
    "INPUT_INVALID",
    "Supply a valid Bot name, token name and lifetime.",
  );
}
