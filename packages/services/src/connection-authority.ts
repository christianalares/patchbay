import { OperationError } from "@patchbay/utils";
import { and, eq, isNull } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type { OwnerAuthority } from "./owner.js";
import { connection, workspace } from "./schema.js";

export type WorkspaceConnectionAuthority = {
  workspaceId: string;
  userId: string;
  sessionId: string;
  epoch: string;
  assertWorkspace: (access: "read" | "manage") => void;
};

export type ConnectionAuthority = OwnerAuthority | WorkspaceConnectionAuthority;

export function connectionWorkspaceId(authority: ConnectionAuthority) {
  return "workspaceId" in authority ? authority.workspaceId : null;
}

export function assertConnectionAuthority(
  authority: ConnectionAuthority,
  access: "read" | "manage" = "manage",
) {
  if ("workspaceId" in authority) {
    authority.assertWorkspace(access);
  } else {
    authority.assert();
  }
}

export function connectionWorkspaceFilter(workspaceId: string | null) {
  return workspaceId === null
    ? isNull(connection.workspaceId)
    : eq(connection.workspaceId, workspaceId);
}

export function requireWorkspaceConnection(
  db: BetterSQLite3Database,
  workspaceId: string,
  connectionId: string,
) {
  const target = db
    .select({ id: connection.id })
    .from(connection)
    .where(
      and(
        eq(connection.id, connectionId),
        eq(connection.workspaceId, workspaceId),
      ),
    )
    .get();
  if (!target) {
    throw new OperationError(
      "CONNECTION_UNAVAILABLE",
      "Connection not found in this Workspace.",
    );
  }
}

export function requireSharedConnectionManager(
  db: BetterSQLite3Database,
  authority: ConnectionAuthority,
  connectionId: string,
) {
  if ("workspaceId" in authority) {
    authority.assertWorkspace("manage");
    const shared = db
      .select({ organizationId: workspace.organizationId })
      .from(workspace)
      .where(eq(workspace.id, authority.workspaceId))
      .get();
    if (shared?.organizationId) {
      requireWorkspaceConnection(db, authority.workspaceId, connectionId);
      return shared.organizationId;
    }
  }
  throw new OperationError(
    "WORKSPACE_UNAVAILABLE",
    "Shared Workspace not found.",
  );
}
