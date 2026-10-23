import {
  toolClassificationWriteSchema,
  toolPolicyInventorySchema,
  toolPolicyWriteSchema,
} from "@patchbay/contracts";
import { OperationError } from "@patchbay/utils";
import { and, eq } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type { OwnerAuthority } from "./owner.js";
import {
  accessGroup,
  accessGroupGrant,
  connection,
  connectionTool,
  toolPolicy,
} from "./schema.js";
import {
  effectiveClassification,
  effectiveToolPolicy,
  hasCurrentSelection,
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
          id: tool.id,
          name: tool.name,
          fingerprint: tool.fingerprint,
          observationRevision: tool.observationRevision,
          classificationRevision: tool.classificationRevision,
          available: tool.available,
          reason: tool.reason,
          blocked: policy?.blocked ?? false,
          selection: policy?.selectedFingerprint
            ? {
                fingerprint: policy.selectedFingerprint,
                state: hasCurrentSelection(tool, policy)
                  ? "current"
                  : "invalidated",
              }
            : null,
          classification: effectiveClassification(tool),
          definitionJson: tool.definition,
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
  return {
    inventory,
    classify(authority: OwnerAuthority, input: unknown) {
      authority.assert();
      const parsed = toolClassificationWriteSchema.safeParse(input);
      if (!parsed.success) {
        throw invalid();
      }
      const args = parsed.data;
      return coordinator.run(() => {
        authority.assert();
        const tool = db
          .select()
          .from(connectionTool)
          .where(
            and(
              eq(connectionTool.id, args.toolId),
              eq(connectionTool.connectionId, args.connectionId),
            ),
          )
          .get();
        if (
          !tool ||
          !tool.available ||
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
    write(authority: OwnerAuthority, input: unknown) {
      authority.assert();
      const parsed = toolPolicyWriteSchema.safeParse(input);
      if (!parsed.success) {
        throw invalid();
      }
      const args = parsed.data;
      return coordinator.run(() => {
        authority.assert();
        return db.transaction((tx) => {
          const current = inventory(authority, {
            id: args.id,
            connectionId: args.connectionId,
          });
          const tool = current.tools.find((tool) => tool.id === args.toolId);
          if (
            current.revision !== args.revision ||
            !tool ||
            tool.fingerprint !== args.definitionFingerprint ||
            tool.observationRevision !== args.observationRevision
          ) {
            throw new OperationError(
              "TOOL_POLICY_CHANGED",
              "The policy or tool definition changed. Refresh policy, review the current definition, and try again.",
            );
          }
          if (args.selected && !tool.available) {
            throw invalid();
          }
          const previous = savedToolPolicy(db, args.id, args.toolId);
          const record = {
            groupId: args.id,
            toolId: args.toolId,
            blocked: args.blocked ?? previous?.blocked ?? false,
            selectedFingerprint:
              args.selected === undefined
                ? (previous?.selectedFingerprint ?? null)
                : args.selected
                  ? tool.fingerprint
                  : null,
            selectedRevision:
              args.selected === undefined
                ? (previous?.selectedRevision ?? null)
                : args.selected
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
    },
  };
}
function invalid() {
  return new OperationError(
    "INPUT_INVALID",
    "Supply current policy/definition revisions and a selection or block change. Refresh policy before retrying.",
  );
}
