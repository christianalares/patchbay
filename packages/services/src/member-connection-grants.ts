import {
  connectionAccessMatrixSchema,
  memberConnectionGrantSaveSchema,
  memberConnectionGrantTargetSchema,
} from "@patchbay/contracts";
import { OperationError } from "@patchbay/utils";
import { and, asc, eq } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import {
  type ConnectionAuthority,
  requireSharedConnectionManager,
} from "./connection-authority.js";
import {
  assertGrantRevision,
  connectionGrantInventory,
  summarizeGrant,
  summarizeGrantTool,
  updateGrantPolicy,
} from "./connection-grant-policy.js";
import type { createConsumerCoordinator } from "./consumer-coordinator.js";
import {
  collaborativeMember,
  collaborativeUser,
  connection,
  memberConnectionGrant,
  workspace,
} from "./schema.js";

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
    assertGrantRevision(grant, args.revision);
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
      const { tools, paused, recoveryRequired } = connectionGrantInventory(
        db,
        connectionId,
      );
      return {
        paused,
        recoveryRequired,
        members: rows.map(({ grant, ...member }) => ({
          ...member,
          grant: summarizeGrant(grant, tools, paused || recoveryRequired),
        })),
        tools: tools.map(summarizeGrantTool),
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
          const policy = updateGrantPolicy(db, args, current);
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
