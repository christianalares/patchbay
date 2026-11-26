import { OperationError, tryCatch } from "@patchbay/utils";
import type Database from "better-sqlite3";
import { DrizzleError, sql } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { readMigrationFiles } from "drizzle-orm/migrator";
import {
  deriveConnectionShortcutName,
  isConnectionShortcutNameConstraint,
  retainedConnectionShortcutNameConflict,
} from "./connection-shortcut-name.js";

export function registerMigrationFunctions(database: Database.Database) {
  database.function(
    "patchbay_connection_shortcut_name_v1",
    { directOnly: true, deterministic: true },
    deriveConnectionShortcutName,
  );
}

export async function migrateInstallation(
  db: BetterSQLite3Database & { $client: Database.Database },
  migrationsFolder: string,
) {
  registerMigrationFunctions(db.$client);
  const [error] = await tryCatch(() => migrate(db, { migrationsFolder }));
  if (error) {
    if (
      error instanceof DrizzleError &&
      isConnectionShortcutNameConstraint(error.cause)
    ) {
      throw retainedConnectionShortcutNameConflict();
    }
    throw error;
  }
}

export function verifyMigrationHistory(
  db: BetterSQLite3Database,
  migrationsFolder: string,
) {
  const supported = readMigrationFiles({ migrationsFolder });
  const applied = db.all(
    sql`SELECT hash, created_at FROM __drizzle_migrations ORDER BY created_at`,
  );

  if (
    applied.length === 0 ||
    applied.length > supported.length ||
    applied.some((row, index) => {
      const migration = supported[index];
      return (
        !migration ||
        typeof row !== "object" ||
        row === null ||
        !("hash" in row) ||
        !("created_at" in row) ||
        row.hash !== migration.hash ||
        row.created_at !== migration.folderMillis
      );
    })
  ) {
    throw incompatibleState();
  }
  return supported.slice(0, applied.length).map((migration) => {
    return {
      id: migration.folderMillis,
      checksum: migration.hash,
    };
  });
}

export function incompatibleState() {
  return new OperationError(
    "STATE_INCOMPATIBLE",
    "The database is corrupt or its migration history is newer, changed, or incomplete. Use the matching Patchbay release or restore a compatible complete backup; no downgrade or reset was attempted.",
  );
}
