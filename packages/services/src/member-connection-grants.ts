import { randomUUID } from "node:crypto";
import {
  connectionAccessMatrixSchema,
  memberConnectionGrantSaveSchema,
  memberConnectionGrantTargetSchema,
} from "@patchbay/contracts";
import { OperationError } from "@patchbay/utils";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import {
  type ConnectionAuthority,
  requireSharedConnectionManager,
} from "./connection-authority.js";
import type { createConsumerCoordinator } from "./consumer-coordinator.js";
import {
  collaborativeMember,
  collaborativeUser,
  connection,
  connectionTool,
  memberConnectionGrant,
  workspace,
} from "./schema.js";
import {
  effectiveToolPolicy,
  hasCurrentSelection,
  observedTool,
} from "./tool-policy.js";

type Grant = typeof memberConnectionGrant.$inferSelect;

// A grant follows one membership, so leaving and joining again cannot restore it.
function currentMemberGrants(db: BetterSQLite3Database) {
  return db
    .select({ grant: memberConnectionGrant })
    .from(memberConnectionGrant)
    .innerJoin(
      connection,
      eq(connection.id, memberConnectionGrant.connectionId),
    )
    .innerJoin(workspace, eq(workspace.id, connection.workspaceId))
    .innerJoin(
      collaborativeMember,
      and(
        eq(collaborativeMember.id, memberConnectionGrant.memberId),
        eq(collaborativeMember.organizationId, workspace.organizationId),
      ),
    );
}

export function currentMemberConnectionGrant(
  db: BetterSQLite3Database,
  userId: string,
  connectionId: string,
) {
  return currentMemberGrants(db)
    .where(
      and(
        eq(collaborativeMember.userId, userId),
        eq(connection.id, connectionId),
      ),
    )
    .get()?.grant;
}

export function memberGrantedConnections(
  db: BetterSQLite3Database,
  userId: string,
) {
  return currentMemberGrants(db)
    .where(eq(collaborativeMember.userId, userId))
    .all()
    .map(({ grant }) => ({ id: grant.connectionId }));
}

export function resolveConnectionGrantSelections(
  db: BetterSQLite3Database,
  args: Pick<
    typeof memberConnectionGrantSaveSchema._output,
    "connectionId" | "mode" | "changes"
  >,
  current?: Grant,
) {
  const selections: Grant["selections"] = { ...current?.selections };
  if (args.mode !== "selected" || args.changes.length === 0) {
    return selections;
  }
  const tools = db
    .select()
    .from(connectionTool)
    .where(
      and(
        eq(connectionTool.connectionId, args.connectionId),
        inArray(
          connectionTool.id,
          args.changes.map(({ toolId }) => toolId),
        ),
      ),
    )
    .all();
  const byId = new Map(tools.map((tool) => [tool.id, tool]));
  for (const change of args.changes) {
    const tool = byId.get(change.toolId);
    if (
      !tool ||
      tool.fingerprint !== change.definitionFingerprint ||
      tool.observationRevision !== change.observationRevision
    ) {
      return null;
    }
    if (!change.selected) {
      delete selections[tool.id];
    } else if (tool.available && tool.definition && tool.fingerprint) {
      selections[tool.id] = {
        selectedFingerprint: tool.fingerprint,
        selectedRevision: tool.observationRevision,
      };
    } else {
      return null;
    }
  }
  return selections;
}

export function createMemberConnectionGrants(
  db: BetterSQLite3Database,
  coordinator: ReturnType<typeof createConsumerCoordinator>,
) {
  function grantFilter(memberId: string, connectionId: string) {
    return and(
      eq(memberConnectionGrant.memberId, memberId),
      eq(memberConnectionGrant.connectionId, connectionId),
    );
  }

  function requireGrantTarget(
    authority: ConnectionAuthority,
    args: typeof memberConnectionGrantTargetSchema._output,
  ) {
    const organizationId = requireSharedConnectionManager(
      db,
      authority,
      args.connectionId,
    );
    const member = db
      .select({ id: collaborativeMember.id })
      .from(collaborativeMember)
      .where(
        and(
          eq(collaborativeMember.id, args.memberId),
          eq(collaborativeMember.organizationId, organizationId),
        ),
      )
      .get();
    if (!member) {
      throw new OperationError(
        "WORKSPACE_MEMBER_UNAVAILABLE",
        "Refresh access to see current Workspace Members.",
      );
    }
    const grant = db
      .select()
      .from(memberConnectionGrant)
      .where(grantFilter(args.memberId, args.connectionId))
      .get();
    if ((grant?.revision ?? null) !== args.revision) {
      throw policyChanged();
    }
    return grant;
  }

  return {
    matrix(authority: ConnectionAuthority, input: unknown) {
      const parsed = connectionAccessMatrixSchema.safeParse(input);
      if (!parsed.success) {
        throw invalidGrant();
      }
      const { connectionId } = parsed.data;
      const organizationId = requireSharedConnectionManager(
        db,
        authority,
        connectionId,
      );
      const rows = db
        .select({
          id: collaborativeMember.id,
          name: collaborativeUser.name,
          email: collaborativeUser.email,
          role: collaborativeMember.role,
          grant: memberConnectionGrant,
        })
        .from(collaborativeMember)
        .innerJoin(
          collaborativeUser,
          eq(collaborativeUser.id, collaborativeMember.userId),
        )
        .leftJoin(
          memberConnectionGrant,
          and(
            eq(memberConnectionGrant.memberId, collaborativeMember.id),
            eq(memberConnectionGrant.connectionId, connectionId),
          ),
        )
        .where(eq(collaborativeMember.organizationId, organizationId))
        .orderBy(asc(collaborativeUser.email), asc(collaborativeMember.id))
        .all();
      const tools = db
        .select()
        .from(connectionTool)
        .where(eq(connectionTool.connectionId, connectionId))
        .orderBy(asc(connectionTool.name))
        .all();
      return {
        members: rows.map(({ grant, ...member }) => {
          if (!grant) {
            return { ...member, grant: null };
          }
          const allowed = tools.filter((tool) => {
            return effectiveToolPolicy(
              grant.mode,
              tool,
              grant.selections[tool.id],
            ).allowed;
          });
          const selections = tools.flatMap((tool) => {
            const selection = grant.selections[tool.id];
            if (!selection) {
              return [];
            }
            return [
              {
                toolId: tool.id,
                current: hasCurrentSelection(tool, selection),
              },
            ];
          });
          return {
            ...member,
            grant: {
              mode: grant.mode,
              revision: grant.revision,
              allowedCount: allowed.length,
              selections,
            },
          };
        }),
        tools: tools.map((tool) => {
          const { definitionJson: _definition, ...summary } =
            observedTool(tool);
          return summary;
        }),
      };
    },
    save(authority: ConnectionAuthority, input: unknown) {
      const parsed = memberConnectionGrantSaveSchema.safeParse(input);
      if (!parsed.success) {
        throw invalidGrant();
      }
      const args = parsed.data;
      return coordinator.run(() => {
        return db.transaction(() => {
          const current = requireGrantTarget(authority, args);
          const selections = resolveConnectionGrantSelections(
            db,
            args,
            current,
          );
          if (!selections) {
            throw policyChanged();
          }
          const policy = {
            mode: args.mode,
            revision: randomUUID(),
            selections,
          };
          db.insert(memberConnectionGrant)
            .values({
              memberId: args.memberId,
              connectionId: args.connectionId,
              ...policy,
            })
            .onConflictDoUpdate({
              target: [
                memberConnectionGrant.memberId,
                memberConnectionGrant.connectionId,
              ],
              set: policy,
            })
            .run();
          return { saved: true };
        });
      });
    },
    remove(authority: ConnectionAuthority, input: unknown) {
      const parsed = memberConnectionGrantTargetSchema.safeParse(input);
      if (!parsed.success) {
        throw invalidGrant();
      }
      const { memberId, connectionId } = parsed.data;
      return coordinator.run(() => {
        return db.transaction(() => {
          requireGrantTarget(authority, parsed.data);
          db.delete(memberConnectionGrant)
            .where(grantFilter(memberId, connectionId))
            .run();
          return { removed: true };
        });
      });
    },
  };
}

function invalidGrant() {
  return new OperationError(
    "INPUT_INVALID",
    "Supply a current Workspace Member, access mode and any tool selections.",
  );
}

function policyChanged() {
  return new OperationError(
    "TOOL_POLICY_CHANGED",
    "The grant or tool definition changed. Refresh access and review it before trying again.",
  );
}
