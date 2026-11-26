import {
  connectionShortcutNameMaxLength,
  normalizeShortcutSegment,
  personalShortcutPrefix,
} from "@patchbay/contracts";
import { OperationError } from "@patchbay/utils";
import { and, eq, isNotNull, isNull, ne } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { connection, workspace } from "./schema.js";

export const connectionShortcutNameConflictCode =
  "CONNECTION_SHORTCUT_NAME_CONFLICT";

// Keep this rule aligned with the version 1 backfill in migration 0025.
export function deriveConnectionShortcutName(label: string) {
  const normalized = normalizeShortcutSegment(label)
    .slice(0, 60)
    .replace(/-$/, "");
  return `pbc-${normalized || "connection"}`;
}

export function scopedShortcutName(label: string, prefix: string) {
  const name = `pbc-${prefix}-${normalizeShortcutSegment(label) || "connection"}`;
  if (
    name.length > connectionShortcutNameMaxLength ||
    !/^pbc-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)
  ) {
    throw new OperationError(
      "INPUT_INVALID",
      `The shortcut "${name}" must use a portable name of at most ${connectionShortcutNameMaxLength} characters. Shorten the Connection name or Shortcut Prefix.`,
    );
  }
  return name;
}

function reservedSharedShortcut(
  db: BetterSQLite3Database,
  name: string,
  excluded: ReturnType<typeof ne> | undefined,
) {
  return db
    .select({ id: connection.id })
    .from(connection)
    .innerJoin(workspace, eq(connection.workspaceId, workspace.id))
    .where(
      and(
        eq(connection.shortcutName, name),
        isNotNull(workspace.organizationId),
        excluded,
      ),
    )
    .get();
}

export function availableConnectionShortcutName(
  db: BetterSQLite3Database,
  label: string,
  id: string | undefined,
  workspaceId: string | null,
) {
  const availableLocally = (name: string) => {
    const reserved = db
      .select({ id: connection.id })
      .from(connection)
      .where(
        and(
          eq(connection.shortcutName, name),
          workspaceId === null
            ? isNull(connection.workspaceId)
            : eq(connection.workspaceId, workspaceId),
          id === undefined ? undefined : ne(connection.id, id),
        ),
      )
      .get();
    return !reserved;
  };

  if (workspaceId === null) {
    const name = deriveConnectionShortcutName(label);
    if (!availableLocally(name)) {
      throw connectionShortcutNameConflict();
    }
    return name;
  }

  const currentWorkspace = db
    .select({
      shared: workspace.organizationId,
      prefix: workspace.shortcutPrefix,
    })
    .from(workspace)
    .where(eq(workspace.id, workspaceId))
    .get();
  if (
    !currentWorkspace ||
    (currentWorkspace.shared && !currentWorkspace.prefix)
  ) {
    throw new OperationError("WORKSPACE_UNAVAILABLE", "Workspace not found.");
  }
  const current =
    id === undefined
      ? undefined
      : db
          .select({ label: connection.name, name: connection.shortcutName })
          .from(connection)
          .where(
            and(eq(connection.id, id), eq(connection.workspaceId, workspaceId)),
          )
          .get();
  if (current?.label === label) {
    return current.name;
  }

  const name = scopedShortcutName(
    label,
    currentWorkspace.prefix ?? personalShortcutPrefix,
  );
  const collision = currentWorkspace.shared
    ? reservedSharedShortcut(
        db,
        name,
        id === undefined ? undefined : ne(connection.id, id),
      )
    : !availableLocally(name);
  if (collision) {
    throw connectionShortcutNameConflict(name);
  }
  return name;
}

export function renameWorkspaceShortcuts(
  db: BetterSQLite3Database,
  workspaceId: string,
  prefix: string,
) {
  const scope = eq(connection.workspaceId, workspaceId);
  const rows = db
    .select({ id: connection.id, label: connection.name })
    .from(connection)
    .where(scope)
    .all();
  const names = new Set<string>();
  const renames = rows.map(({ id, label }) => {
    const name = scopedShortcutName(label, prefix);
    if (
      names.has(name) ||
      reservedSharedShortcut(db, name, ne(connection.workspaceId, workspaceId))
    ) {
      throw connectionShortcutNameConflict(name);
    }
    names.add(name);
    return { id, name };
  });

  // A new name may briefly overlap another row's old name in this Workspace.
  db.update(connection).set({ shortcutName: connection.id }).where(scope).run();
  for (const { id, name } of renames) {
    db.update(connection)
      .set({ shortcutName: name })
      .where(and(scope, eq(connection.id, id)))
      .run();
  }
  db.update(workspace)
    .set({ shortcutPrefix: prefix })
    .where(eq(workspace.id, workspaceId))
    .run();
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

export function connectionShortcutNameConflict(name?: string) {
  return new OperationError(
    connectionShortcutNameConflictCode,
    name
      ? `The shortcut "${name}" already exists. Choose a different Connection name or Shortcut Prefix.`
      : "Choose a different Connection name. Another Connection name generates the same shortcut.",
  );
}

export function retainedConnectionShortcutNameConflict() {
  return new OperationError(
    connectionShortcutNameConflictCode,
    "Saved Connection names generate the same shortcut. Use the matching Patchbay release to rename the conflicting Connections, then retry the upgrade or export a fresh backup to restore.",
  );
}
