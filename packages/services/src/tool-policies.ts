import {
  toolClassificationWriteSchema,
  toolPolicyInventorySchema,
  toolPolicySaveSchema,
  toolPolicyWriteSchema,
} from "@patchbay/contracts";
import { OperationError } from "@patchbay/utils";
import { and, eq } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import {
  assertConnectionAuthority,
  type ConnectionAuthority,
  connectionWorkspaceFilter,
  connectionWorkspaceId,
  requireSharedConnectionManager,
} from "./connection-authority.js";
import type { OwnerAuthority } from "./owner.js";
import {
  accessGroup,
  accessGroupGrant,
  connection,
  connectionTool,
  toolPolicy,
} from "./schema.js";
import {
  effectiveToolPolicy,
  hasCurrentSelection,
  observedTool,
  savedToolPolicy,
} from "./tool-policy.js";

export function createToolPolicyService(
  db: BetterSQLite3Database,
  coordinator: ReturnType<
    typeof import("./consumer-coordinator.js").createConsumerCoordinator
  >,
) {
  function inventory(authority: OwnerAuthority, input: unknown) {
    authority.assert();
    const parsed = toolPolicyInventorySchema.safeParse(input);
    if (!parsed.success) {
      throw invalid();
    }
    const { id, connectionId } = parsed.data;
    const group = db
      .select()
      .from(accessGroup)
      .where(eq(accessGroup.id, id))
      .get();
    const grant = db
      .select()
      .from(accessGroupGrant)
      .where(
        and(
          eq(accessGroupGrant.groupId, id),
          eq(accessGroupGrant.connectionId, connectionId),
        ),
      )
      .get();
    if (!group || !grant) {
      throw new OperationError(
        "ACCESS_GROUP_UNAVAILABLE",
        "Refresh the Access Group and its Connection grants.",
      );
    }
    const tools = db
      .select()
      .from(connectionTool)
      .where(eq(connectionTool.connectionId, connectionId))
      .orderBy(connectionTool.name)
      .all()
      .map((tool) => {
        const policy = savedToolPolicy(db, id, tool.id);
        return {
          ...observedTool(tool),
          blocked: policy?.blocked ?? false,
          selection: policy?.selectedFingerprint
            ? {
                fingerprint: policy.selectedFingerprint,
                state: hasCurrentSelection(tool, policy)
                  ? "current"
                  : "invalidated",
              }
            : null,
          effective: effectiveToolPolicy(grant.mode, tool, policy),
        };
      });
    const target = db
      .select({
        id: connection.id,
        name: connection.name,
        providerName: connection.providerName,
        endpoint: connection.endpoint,
      })
      .from(connection)
      .where(eq(connection.id, connectionId))
      .get();
    if (!target) {
      throw new OperationError(
        "CONNECTION_UNAVAILABLE",
        "Refresh the shared Connections list.",
      );
    }
    return {
      groupName: group.name,
      connection: target,
      id,
      connectionId,
      revision: group.revision,
      mode: grant.mode,
      tools,
    };
  }
  function save(
    authority: OwnerAuthority,
    args: Omit<typeof toolPolicySaveSchema._output, "mode"> & {
      mode?: typeof toolPolicySaveSchema._output.mode;
    },
  ) {
    return coordinator.run(() => {
      authority.assert();
      return db.transaction((tx) => {
        const current = inventory(authority, {
          id: args.id,
          connectionId: args.connectionId,
        });
        if (current.revision !== args.revision) {
          throw changed();
        }
        for (const change of args.changes) {
          const tool = current.tools.find((tool) => tool.id === change.toolId);
          if (
            !tool ||
            tool.fingerprint !== change.definitionFingerprint ||
            tool.observationRevision !== change.observationRevision
          ) {
            throw changed();
          }
          if (change.selected && !tool.available) {
            throw invalid();
          }
          const previous = savedToolPolicy(db, args.id, change.toolId);
          const record = {
            groupId: args.id,
            toolId: change.toolId,
            blocked: change.blocked ?? previous?.blocked ?? false,
            selectedFingerprint:
              change.selected === undefined
                ? (previous?.selectedFingerprint ?? null)
                : change.selected
                  ? tool.fingerprint
                  : null,
            selectedRevision:
              change.selected === undefined
                ? (previous?.selectedRevision ?? null)
                : change.selected
                  ? tool.observationRevision
                  : null,
          };
          tx.insert(toolPolicy)
            .values(record)
            .onConflictDoUpdate({
              target: [toolPolicy.groupId, toolPolicy.toolId],
              set: record,
            })
            .run();
        }
        if (args.mode !== undefined) {
          tx.update(accessGroupGrant)
            .set({ mode: args.mode })
            .where(
              and(
                eq(accessGroupGrant.groupId, args.id),
                eq(accessGroupGrant.connectionId, args.connectionId),
              ),
            )
            .run();
        }
        tx.update(accessGroup)
          .set({ revision: current.revision + 1 })
          .where(eq(accessGroup.id, args.id))
          .run();
        return inventory(authority, {
          id: args.id,
          connectionId: args.connectionId,
        });
      });
    });
  }
  return {
    inventory,
    classify(authority: ConnectionAuthority, input: unknown) {
      assertConnectionAuthority(authority);
      const parsed = toolClassificationWriteSchema.safeParse(input);
      if (!parsed.success) {
        throw invalid();
      }
      const args = parsed.data;
      return coordinator.run(() => {
        if ("workspaceId" in authority) {
          requireSharedConnectionManager(db, authority, args.connectionId);
        } else {
          authority.assert();
        }
        const workspaceId = connectionWorkspaceId(authority);
        const observed = db
          .select({ tool: connectionTool })
          .from(connectionTool)
          .innerJoin(connection, eq(connection.id, connectionTool.connectionId))
          .where(
            and(
              eq(connectionTool.id, args.toolId),
              eq(connectionTool.connectionId, args.connectionId),
              connectionWorkspaceFilter(workspaceId),
            ),
          )
          .get();
        const tool = observed?.tool;
        if (
          !tool?.available ||
          !tool.definition ||
          tool.fingerprint !== args.definitionFingerprint ||
          tool.observationRevision !== args.observationRevision ||
          tool.classificationRevision !== args.classificationRevision
        ) {
          throw new OperationError(
            "TOOL_POLICY_CHANGED",
            "The tool definition or classification changed. Probe and refresh policy, review the current definition and classification, and try again.",
          );
        }
        db.update(connectionTool)
          .set({
            ownerClassification: args.classification,
            classificationFingerprint: tool.fingerprint,
            classificationObservationRevision: tool.observationRevision,
            classificationRevision: tool.classificationRevision + 1,
          })
          .where(eq(connectionTool.id, tool.id))
          .run();
        return {
          connectionId: args.connectionId,
          toolId: tool.id,
          classification: args.classification,
          classificationRevision: tool.classificationRevision + 1,
        };
      });
    },
    save(authority: OwnerAuthority, input: unknown) {
      authority.assert();
      const parsed = toolPolicySaveSchema.safeParse(input);
      if (!parsed.success) {
        throw invalid();
      }
      return save(authority, parsed.data);
    },
    write(authority: OwnerAuthority, input: unknown) {
      authority.assert();
      const parsed = toolPolicyWriteSchema.safeParse(input);
      if (!parsed.success) {
        throw invalid();
      }
      const { id, connectionId, revision, ...change } = parsed.data;
      return save(authority, { id, connectionId, revision, changes: [change] });
    },
  };
}
function invalid() {
  return new OperationError(
    "INPUT_INVALID",
    "Supply current policy/definition revisions and a selection or block change. Refresh policy before retrying.",
  );
}

function changed() {
  return new OperationError(
    "TOOL_POLICY_CHANGED",
    "The policy or tool definition changed. Refresh policy, review the current definition, and try again.",
  );
}
