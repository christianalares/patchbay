import { randomUUID } from "node:crypto";
import { closeSync, existsSync, openSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { installationStatusSchema } from "@patchbay/contracts";
import { OperationError, tryCatch } from "@patchbay/utils";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import {
  keyVerifier,
  readInstallationKey,
  verifyInstallationKey,
} from "./installation-key.js";
import { acquireInstallationLock } from "./installation-lock.js";
import { incompatibleState, verifyMigrationHistory } from "./migrations.js";
import { installation } from "./schema.js";
import { prepareStorage } from "./storage.js";

export async function openInstallation(directory: string) {
  const dataDir = prepareStorage(directory);
  const releaseLock = await acquireInstallationLock(dataDir);
  let sqlite: Database.Database | undefined;
  let opened = false;

  try {
    const key = readInstallationKey(dataDir);
    const databasePath = join(dataDir, "patchbay.sqlite");
    const existing = existsSync(databasePath);

    if (!existing) {
      closeSync(openSync(databasePath, "ax", 0o600));
    }

    sqlite = new Database(databasePath);
    const db = drizzle(sqlite);
    const migrationsFolder = fileURLToPath(
      new URL("../drizzle", import.meta.url),
    );
    if (existing) {
      const [error] = await tryCatch(() => {
        verifyMigrationHistory(db, migrationsFolder);
        const saved = db.select().from(installation).get();
        verifyInstallationKey(
          key,
          saved?.installationId ?? "",
          saved?.keyVerifier ?? null,
        );
      });

      if (error) {
        throw error instanceof OperationError ? error : incompatibleState();
      }
    }

    sqlite.pragma("journal_mode = WAL");
    sqlite.pragma("foreign_keys = ON");
    sqlite.pragma("busy_timeout = 5000");
    sqlite.pragma("synchronous = FULL");
    migrate(db, { migrationsFolder });

    if (!existing) {
      const installationId = randomUUID();
      db.insert(installation)
        .values({
          installationId,
          createdAt: new Date().toISOString(),
          keyVerifier: keyVerifier(key, installationId),
        })
        .run();
    }

    const saved = db.select().from(installation).get();
    const status = installationStatusSchema.parse({
      ready: true,
      setup: "required",
      installationId: saved?.installationId,
      createdAt: saved?.createdAt,
    });

    opened = true;
    const database = sqlite;
    return {
      getStatus() {
        return status;
      },
      close() {
        database.close();
        releaseLock();
      },
    };
  } finally {
    if (!opened) {
      sqlite?.close();
      releaseLock();
    }
  }
}

export type Installation = Awaited<ReturnType<typeof openInstallation>>;
