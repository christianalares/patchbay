import { OperationError } from "@patchbay/utils";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import {
  accessGroup,
  accessGroupGrant,
  connectionTool,
  toolPolicy,
} from "./schema.js";
import { installToolObservation } from "./tool-observations.js";
import { effectiveToolPolicy, savedToolPolicy } from "./tool-policy.js";

type Observation = Parameters<typeof installToolObservation>[2];
export function consolidateConnectionPolicy(
  db: BetterSQLite3Database,
  targetId: string,
  sourceId: string,
  targetTools: Observation,
  sourceTools: Observation,
  mergedTools: Observation,
  movedScopeId: string,
) {
  const grants = db
    .select()
    .from(accessGroupGrant)
    .where(inArray(accessGroupGrant.connectionId, [targetId, sourceId]))
    .all();
  const groupIds = [...new Set(grants.map((grant) => grant.groupId))];
  if (groupIds.length > 64 || groupIds.length * mergedTools.length > 10000) {
    throw new OperationError(
      "CONSOLIDATION_TOO_LARGE",
      "Consolidation supports at most 64 affected Access Groups and 10,000 tool policy selections. Review and reduce affected policy scope before consolidating.",
    );
  }
  installToolObservation(db, targetId, targetTools);
  installToolObservation(db, sourceId, sourceTools);
  const previousTools = db
    .select()
    .from(connectionTool)
    .where(inArray(connectionTool.connectionId, [targetId, sourceId]))
    .all();
  const policies = groupIds.map((groupId) => {
    const allowed = new Set<string>();
    const blocked = new Set<string>();
    const routes = new Map<string, Set<string>>();
    for (const tool of previousTools) {
      const grant = grants.find((grant) => {
        return (
          grant.groupId === groupId && grant.connectionId === tool.connectionId
        );
      });
      if (!grant) {
        continue;
      }
      const policy = savedToolPolicy(db, groupId, tool.id);
      if (policy?.blocked) {
        blocked.add(tool.name);
      }
      if (effectiveToolPolicy(grant.mode, tool, policy).allowed) {
        allowed.add(tool.name);
        const accepted = routes.get(tool.name) ?? new Set<string>();
        accepted.add(
          tool.connectionId === sourceId
            ? movedScopeId
            : (tool.credentialId ?? targetId),
        );
        routes.set(tool.name, accepted);
      }
    }
    for (const name of allowed) {
      const merged = mergedTools.find((tool) => tool.name === name);
      if (
        !merged?.available ||
        !routes.get(name)?.has(merged.credentialId ?? targetId)
      ) {
        throw new OperationError(
          "CONSOLIDATION_POLICY_CONFLICT",
          "An Access Group relies on a conflicting or different credential route for an overlapping tool. Keep the Connections separate or explicitly review that group policy before consolidation.",
        );
      }
    }
    return { groupId, allowed, blocked };
  });
  installToolObservation(db, targetId, mergedTools);
  const tools = db
    .select()
    .from(connectionTool)
    .where(eq(connectionTool.connectionId, targetId))
    .all();
  for (const policy of policies) {
    db.insert(accessGroupGrant)
      .values({
        groupId: policy.groupId,
        connectionId: targetId,
        mode: "selected",
      })
      .onConflictDoUpdate({
        target: [accessGroupGrant.groupId, accessGroupGrant.connectionId],
        set: { mode: "selected" },
      })
      .run();
    db.delete(accessGroupGrant)
      .where(
        and(
          eq(accessGroupGrant.groupId, policy.groupId),
          eq(accessGroupGrant.connectionId, sourceId),
        ),
      )
      .run();
    for (const tool of tools) {
      const selected =
        policy.allowed.has(tool.name) &&
        tool.available &&
        tool.fingerprint !== null;
      const rules = {
        groupId: policy.groupId,
        toolId: tool.id,
        selectedFingerprint: selected ? tool.fingerprint : null,
        selectedRevision: selected ? tool.observationRevision : null,
        blocked: !selected && policy.blocked.has(tool.name),
      };
      db.insert(toolPolicy)
        .values(rules)
        .onConflictDoUpdate({
          target: [toolPolicy.groupId, toolPolicy.toolId],
          set: rules,
        })
        .run();
    }
    db.update(accessGroup)
      .set({ revision: sql`${accessGroup.revision}+1` })
      .where(eq(accessGroup.id, policy.groupId))
      .run();
  }
  return {
    affectedGroups: groupIds.length,
    mode: "selected" as const,
    futureToolsRequireSelection: true as const,
  };
}
