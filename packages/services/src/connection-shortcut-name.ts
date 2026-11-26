import { OperationError } from "@patchbay/utils";

export const connectionShortcutNameConflictCode =
  "CONNECTION_SHORTCUT_NAME_CONFLICT";

// Keep this rule aligned with the version 1 backfill in migration 0025.
export function deriveConnectionShortcutName(label: string) {
  const normalized = label
    .replace(/[^A-Za-z0-9]+/g, "-")
    .toLowerCase()
    .replace(/^-|-$/g, "")
    .slice(0, 60)
    .replace(/-$/, "");
  return `pbc-${normalized || "connection"}`;
}

export function isConnectionShortcutNameConstraint(error: unknown) {
  return (
    error instanceof Error &&
    "code" in error &&
    error.code === "SQLITE_CONSTRAINT_UNIQUE" &&
    [
      "UNIQUE constraint failed: connection.shortcut_name",
      "UNIQUE constraint failed: connection.workspace_id, connection.shortcut_name",
    ].includes(error.message)
  );
}

export function connectionShortcutNameConflict() {
  return new OperationError(
    connectionShortcutNameConflictCode,
    "Choose a different Connection name. Another Connection name generates the same shortcut.",
  );
}

export function retainedConnectionShortcutNameConflict() {
  return new OperationError(
    connectionShortcutNameConflictCode,
    "Saved Connection names generate the same shortcut. Use the matching Patchbay release to rename the conflicting Connections, then retry the upgrade or export a fresh backup to restore.",
  );
}
