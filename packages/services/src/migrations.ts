import { OperationError } from "@patchbay/utils";
import { sql } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { readMigrationFiles } from "drizzle-orm/migrator";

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
