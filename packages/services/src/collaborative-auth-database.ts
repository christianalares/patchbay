import { AsyncLocalStorage } from "node:async_hooks";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { OperationError } from "@patchbay/utils";
import type {
  BetterAuthOptions,
  DBAdapter,
  DBTransactionAdapter,
} from "better-auth";
import { and, eq, gt, sql } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import {
  collaborativeAccount,
  collaborativeInvitation,
  collaborativeMember,
  collaborativeOrganization,
  collaborativeSession,
  collaborativeUser,
  collaborativeVerification,
} from "./collaborative-schema.js";

export function createCollaborativeAuthDatabase(db: BetterSQLite3Database) {
  const adapt = drizzleAdapter(db, {
    provider: "sqlite",
    schema: {
      user: collaborativeUser,
      account: collaborativeAccount,
      session: collaborativeSession,
      verification: collaborativeVerification,
      organization: collaborativeOrganization,
      member: collaborativeMember,
      invitation: collaborativeInvitation,
    },
  });
  let settled = Promise.resolve();
  let pendingTransaction = false;
  const transactionScope = new AsyncLocalStorage<{ active: boolean }>();

  function serialize<T>(operation: () => T | Promise<T>) {
    if (transactionScope.getStore()?.active) {
      return Promise.resolve().then(operation);
    }
    const pending = settled.then(operation);
    settled = pending.then(
      () => {},
      () => {},
    );
    return pending;
  }

  function transaction<T>(operation: () => Promise<T>) {
    if (transactionScope.getStore()?.active) {
      return operation();
    }
    // Better Auth's public Organization API spans multiple adapter calls.
    // Keep those calls and Patchbay writes in one SQLite transaction.
    return serialize(async () => {
      db.run(sql`BEGIN IMMEDIATE`);
      pendingTransaction = true;
      const scope = { active: true };
      try {
        const result = await transactionScope.run(scope, operation);
        db.run(sql`COMMIT`);
        return result;
      } catch (error) {
        db.run(sql`ROLLBACK`);
        throw error;
      } finally {
        scope.active = false;
        pendingTransaction = false;
      }
    });
  }

  function adapter(options: BetterAuthOptions): DBAdapter {
    const base = adapt(options);

    return {
      ...base,
      create<T extends Record<string, unknown>, R = T>(
        input: Parameters<typeof base.create<T, R>>[0],
      ) {
        return serialize(() => base.create<T, R>(input));
      },
      findOne<T>(input: Parameters<typeof base.findOne<T>>[0]) {
        return serialize(() => base.findOne<T>(input));
      },
      findMany<T>(input: Parameters<typeof base.findMany<T>>[0]) {
        return serialize(() => base.findMany<T>(input));
      },
      count: (input) => serialize(() => base.count(input)),
      update<T>(input: Parameters<typeof base.update<T>>[0]) {
        return serialize(() => base.update<T>(input));
      },
      updateMany: (input) => serialize(() => base.updateMany(input)),
      delete: (input) => serialize(() => base.delete(input)),
      deleteMany: (input) => serialize(() => base.deleteMany(input)),
      consumeOne<T>(input: Parameters<typeof base.consumeOne<T>>[0]) {
        return serialize(() => base.consumeOne<T>(input));
      },
      incrementOne<T>(input: Parameters<typeof base.incrementOne<T>>[0]) {
        return serialize(() => base.incrementOne<T>(input));
      },
      transaction<T>(callback: (tx: DBTransactionAdapter) => Promise<T>) {
        return transaction(() => callback(base));
      },
    };
  }

  function assertOutsideOtherTransaction() {
    // Synchronous provider handoff checks must see committed Workspace state.
    if (pendingTransaction && !transactionScope.getStore()?.active) {
      throw new OperationError(
        "SERVER_BUSY",
        "Workspace access is changing. Retry shortly.",
      );
    }
  }

  return {
    adapter,
    serialize,
    transaction,
    assertOutsideOtherTransaction,
    assertActiveSession(userId: string, sessionId: string) {
      assertOutsideOtherTransaction();
      const current = db
        .select({ id: collaborativeSession.id })
        .from(collaborativeSession)
        .where(
          and(
            eq(collaborativeSession.id, sessionId),
            eq(collaborativeSession.userId, userId),
            gt(collaborativeSession.expiresAt, new Date()),
          ),
        )
        .get();
      if (!current) {
        throw new OperationError(
          "UNAUTHORIZED",
          "Sign in with GitHub to continue.",
        );
      }
    },
  };
}
