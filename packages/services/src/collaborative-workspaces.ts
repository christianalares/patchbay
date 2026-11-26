import { randomUUID } from "node:crypto";
import {
  personalWorkspaceName,
  workspaceCreateSchema,
  workspaceIdSchema,
} from "@patchbay/contracts";
import { OperationError } from "@patchbay/utils";
import { and, asc, eq } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type { createCollaborativeAuthDatabase } from "./collaborative-auth-database.js";
import {
  collaborativeMember,
  collaborativeOrganization,
  workspace,
} from "./collaborative-schema.js";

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
    }
  );
}

export function createCollaborativeWorkspaces(
  db: BetterSQLite3Database,
  persistence: ReturnType<typeof createCollaborativeAuthDatabase>,
  identity: {
    sessionUserId: (headers: Headers) => Promise<string | undefined>;
    createOrganization: (
      name: string,
      slug: string,
      headers: Headers,
    ) => Promise<{ id: string }>;
    renameOrganization: (
      id: string,
      name: string,
      headers: Headers,
    ) => Promise<{ name: string } | null>;
  },
) {
  async function requireUser(headers: Headers) {
    const userId = headers.has("authorization")
      ? undefined
      : await identity.sessionUserId(headers);
    if (!userId) {
      throw new OperationError(
        "UNAUTHORIZED",
        "Sign in with GitHub to continue.",
      );
    }
    return userId;
  }

  function sharedWorkspaces(userId: string) {
    return db
      .select({
        summary: {
          id: workspace.id,
          name: collaborativeOrganization.name,
          role: collaborativeMember.role,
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

  function requireSharedWorkspace(id: string, userId: string) {
    const shared = sharedWorkspaces(userId).where(eq(workspace.id, id)).get();
    if (!shared) {
      throw workspaceUnavailable();
    }
    return {
      ...shared,
      summary: { ...shared.summary, kind: "shared" as const },
    };
  }

  return {
    async list(headers: Headers) {
      const userId = await requireUser(headers);
      return persistence.serialize(() => {
        const personal = findPersonalWorkspace(db, userId);
        if (!personal) {
          throw workspaceUnavailable();
        }
        const rows = sharedWorkspaces(userId)
          .orderBy(asc(collaborativeOrganization.name), asc(workspace.id))
          .all();
        const shared = rows.map(({ summary }) => summary);
        return { personal, shared };
      });
    },
    async inspect(input: unknown, headers: Headers) {
      const userId = await requireUser(headers);
      const parsed = workspaceIdSchema.safeParse(input);
      if (!parsed.success) {
        throw workspaceUnavailable();
      }
      return persistence.serialize(() => {
        const personal = findPersonalWorkspace(db, userId);
        return personal?.id === parsed.data.id
          ? personal
          : requireSharedWorkspace(parsed.data.id, userId).summary;
      });
    },
    async create(input: unknown, headers: Headers) {
      return persistence.transaction(async () => {
        const userId = await requireUser(headers);
        const name = workspaceName(input);
        const id = randomUUID();
        const organization = await identity.createOrganization(
          name,
          id,
          headers,
        );
        db.insert(workspace)
          .values({ id, organizationId: organization.id })
          .run();
        return requireSharedWorkspace(id, userId).summary;
      });
    },
    async rename(id: string, input: unknown, headers: Headers) {
      return persistence.transaction(async () => {
        const userId = await requireUser(headers);
        if (!workspaceIdSchema.safeParse({ id }).success) {
          throw workspaceUnavailable();
        }
        const shared = requireSharedWorkspace(id, userId);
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
          headers,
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
  };
}

function workspaceName(input: unknown) {
  const parsed = workspaceCreateSchema.safeParse(input);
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
