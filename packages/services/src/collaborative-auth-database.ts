import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import type {
  BetterAuthOptions,
  DBAdapter,
  DBTransactionAdapter,
} from "better-auth";
import { sql } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import {
  collaborativeAccount,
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
    },
  });
  let settled = Promise.resolve();

  function serialize<T>(operation: () => T | Promise<T>) {
    const pending = settled.then(operation);
    settled = pending.then(
      () => {},
      () => {},
    );
    return pending;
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
        // Better Auth's transaction callback is async. better-sqlite3's
        // transaction helper only accepts synchronous callbacks.
        return serialize(async () => {
          db.run(sql`BEGIN IMMEDIATE`);
          try {
            const result = await callback(base);
            db.run(sql`COMMIT`);
            return result;
          } catch (error) {
            db.run(sql`ROLLBACK`);
            throw error;
          }
        });
      },
    };
  }

  return { adapter, serialize };
}
