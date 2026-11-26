import { randomUUID } from "node:crypto";
import {
  personalShortcutPrefix,
  personalWorkspaceName,
  suggestShortcutPrefix,
  workspaceCreateSchema,
  workspaceIdSchema,
  workspaceRenameSchema,
  workspaceShortcutPrefixEditSchema,
} from "@patchbay/contracts";
import { OperationError } from "@patchbay/utils";
import { and, asc, eq } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type { createCollaborativeAuthDatabase } from "./collaborative-auth-database.js";
import {
  collaborativeAccount,
  collaborativeMember,
  collaborativeOrganization,
  workspace,
} from "./collaborative-schema.js";
import { renameWorkspaceShortcuts } from "./connection-shortcut-name.js";

export function githubPersonalWorkspace(
  db: BetterSQLite3Database,
  userId: string,
) {
  const github = db
    .select({ id: collaborativeAccount.id })
    .from(collaborativeAccount)
    .where(
      and(
        eq(collaborativeAccount.userId, userId),
        eq(collaborativeAccount.providerId, "github"),
      ),
    )
    .get();
  return github && findPersonalWorkspace(db, userId);
}

export function findPersonalWorkspace(
  db: BetterSQLite3Database,
  userId: string,
) {
  const personal = db
    .select({ id: workspace.id })
    .from(workspace)
    .where(eq(workspace.personalOwnerId, userId))
    .get();
  return (
    personal && {
      ...personal,
      kind: "personal" as const,
      name: personalWorkspaceName,
      shortcutPrefix: personalShortcutPrefix,
    }
  );
}

function sharedWorkspaces(db: BetterSQLite3Database, userId: string) {
  return db
    .select({
      summary: {
        id: workspace.id,
        name: collaborativeOrganization.name,
        role: collaborativeMember.role,
        shortcutPrefix: workspace.shortcutPrefix,
      },
      organizationId: collaborativeOrganization.id,
    })
    .from(workspace)
    .innerJoin(
      collaborativeOrganization,
      eq(workspace.organizationId, collaborativeOrganization.id),
    )
    .innerJoin(
      collaborativeMember,
      and(
        eq(collaborativeMember.organizationId, collaborativeOrganization.id),
        eq(collaborativeMember.userId, userId),
      ),
    );
}

export function listSharedWorkspaces(
  db: BetterSQLite3Database,
  userId: string,
) {
  return sharedWorkspaces(db, userId)
    .orderBy(asc(collaborativeOrganization.name), asc(workspace.id))
    .all()
    .map(({ summary }) => summary);
}

function requireSharedWorkspace(
  db: BetterSQLite3Database,
  id: string,
  userId: string,
) {
  const shared = sharedWorkspaces(db, userId).where(eq(workspace.id, id)).get();
  if (!shared) {
    throw workspaceUnavailable();
  }
  return {
    ...shared,
    summary: { ...shared.summary, kind: "shared" as const },
  };
}

export function requireWorkspaceAccess(
  db: BetterSQLite3Database,
  id: string,
  userId: string,
  access: "read" | "manage",
) {
  if (!workspaceIdSchema.safeParse({ id }).success) {
    throw workspaceUnavailable();
  }
  if (findPersonalWorkspace(db, userId)?.id === id) {
    return;
  }

  const { summary } = requireSharedWorkspace(db, id, userId);
  if (
    access === "manage" &&
    summary.role !== "owner" &&
    summary.role !== "admin"
  ) {
    throw new OperationError(
      "FORBIDDEN",
      "Only Workspace Owners and Admins can manage this Workspace's resources.",
    );
  }
}

export function createCollaborativeWorkspaces(
  db: BetterSQLite3Database,
  persistence: ReturnType<typeof createCollaborativeAuthDatabase>,
  identity: {
    requireUser: () => Promise<string>;
    createOrganization: (name: string, slug: string) => Promise<{ id: string }>;
    renameOrganization: (
      id: string,
      name: string,
    ) => Promise<{ name: string } | null>;
  },
) {
  return {
    async list() {
      const userId = await identity.requireUser();
      return persistence.serialize(() => {
        const personal = findPersonalWorkspace(db, userId);
        if (!personal) {
          throw workspaceUnavailable();
        }
        const shared = listSharedWorkspaces(db, userId);
        return { personal, shared };
      });
    },
    async inspect(input: unknown, expectedPersonalId?: string) {
      const userId = await identity.requireUser();
      const parsed = workspaceIdSchema.safeParse(input);
      if (!parsed.success) {
        throw workspaceUnavailable();
      }
      return persistence.serialize(() => {
        const personal = findPersonalWorkspace(db, userId);
        if (
          expectedPersonalId !== undefined &&
          personal?.id !== expectedPersonalId
        ) {
          throw workspaceUnavailable();
        }
        return personal?.id === parsed.data.id
          ? personal
          : requireSharedWorkspace(db, parsed.data.id, userId).summary;
      });
    },
    async create(input: unknown) {
      return persistence.transaction(async () => {
        const userId = await identity.requireUser();
        const parsed = workspaceCreateSchema.safeParse(input);
        if (!parsed.success) {
          throw new OperationError(
            "INPUT_INVALID",
            parsed.error.issues[0]?.message ?? "Enter Workspace settings.",
          );
        }
        const { name, prefix } = parsed.data;
        const id = randomUUID();
        const organization = await identity.createOrganization(name, id);
        db.insert(workspace)
          .values({
            id,
            organizationId: organization.id,
            shortcutPrefix: prefix || suggestShortcutPrefix(name),
          })
          .run();
        return requireSharedWorkspace(db, id, userId).summary;
      });
    },
    async rename(id: string, input: unknown) {
      return persistence.transaction(async () => {
        const userId = await identity.requireUser();
        if (!workspaceIdSchema.safeParse({ id }).success) {
          throw workspaceUnavailable();
        }
        const shared = requireSharedWorkspace(db, id, userId);
        if (shared.summary.role === "member") {
          throw new OperationError(
            "FORBIDDEN",
            "Only Workspace Owners and Admins can change the name.",
          );
        }

        const name = workspaceName(input);
        const organization = await identity.renameOrganization(
          shared.organizationId,
          name,
        );
        if (!organization) {
          throw workspaceUnavailable();
        }
        return {
          ...shared.summary,
          name: organization.name,
        };
      });
    },
    async editShortcutPrefix(input: unknown) {
      const parsed = workspaceShortcutPrefixEditSchema.safeParse(input);
      if (!parsed.success) {
        throw new OperationError(
          "INPUT_INVALID",
          parsed.error.issues[0]?.message ?? "Enter a Shortcut Prefix.",
        );
      }
      const { id, prefix, observedPrefix } = parsed.data;
      return persistence.transaction(async () => {
        const userId = await identity.requireUser();
        const { summary } = requireSharedWorkspace(db, id, userId);
        if (summary.role !== "owner" && summary.role !== "admin") {
          throw new OperationError(
            "FORBIDDEN",
            "Only Workspace Owners and Admins can change the Shortcut Prefix.",
          );
        }
        if (summary.shortcutPrefix !== observedPrefix) {
          throw new OperationError(
            "WORKSPACE_SHORTCUT_PREFIX_CHANGED",
            "The saved Shortcut Prefix changed. Reload the Workspace to review the current prefix before saving again.",
          );
        }
        if (summary.shortcutPrefix !== prefix) {
          renameWorkspaceShortcuts(db, id, prefix);
        }
        return { ...summary, shortcutPrefix: prefix };
      });
    },
  };
}

function workspaceName(input: unknown) {
  const parsed = workspaceRenameSchema.omit({ id: true }).safeParse(input);
  if (!parsed.success) {
    throw new OperationError(
      "INPUT_INVALID",
      "Enter a Workspace name of 1 to 100 characters.",
    );
  }
  return parsed.data.name;
}

function workspaceUnavailable() {
  return new OperationError("WORKSPACE_UNAVAILABLE", "Workspace not found.");
}
