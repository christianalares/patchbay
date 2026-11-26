import { eq, isNull } from "drizzle-orm";
import type { OwnerAuthority } from "./owner.js";
import { connection } from "./schema.js";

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
