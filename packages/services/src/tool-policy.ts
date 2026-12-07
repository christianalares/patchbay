import type { accessModeSchema } from '@patchbay/contracts'
import { and, eq } from 'drizzle-orm'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import type { connectionTool } from './schema.js'
import { toolPolicy } from './schema.js'

type ToolSelection = Pick<
  typeof toolPolicy.$inferSelect,
  'selectedFingerprint' | 'selectedRevision'
>
type ToolRules = ToolSelection & { blocked?: boolean }
type ObservedPolicyTool = Pick<
  typeof connectionTool.$inferSelect,
  | 'fingerprint'
  | 'observationRevision'
  | 'ownerClassification'
  | 'classificationFingerprint'
  | 'classificationObservationRevision'
>

export function savedToolPolicy(db: BetterSQLite3Database, groupId: string, toolId: string) {
  return db
    .select()
    .from(toolPolicy)
    .where(and(eq(toolPolicy.groupId, groupId), eq(toolPolicy.toolId, toolId)))
    .get()
}

export function effectiveClassification(
  tool: Pick<
    typeof connectionTool.$inferSelect,
    | 'available'
    | 'fingerprint'
    | 'observationRevision'
    | 'ownerClassification'
    | 'classificationFingerprint'
    | 'classificationObservationRevision'
  >,
  reviewer: 'owner' | 'workspace-review' = 'owner',
) {
  const current =
    tool.available &&
    tool.classificationFingerprint === tool.fingerprint &&
    tool.classificationObservationRevision === tool.observationRevision

  return {
    value: current ? tool.ownerClassification : 'unknown',
    provenance: current ? reviewer : 'unreviewed',
    saved: tool.classificationFingerprint
      ? {
          value: tool.ownerClassification,
          state: current ? 'current' : 'invalidated',
          fingerprint: tool.classificationFingerprint,
        }
      : null,
  } as const
}

export function hasCurrentSelection(
  tool: typeof connectionTool.$inferSelect,
  policy?: ToolSelection,
) {
  return !!(tool.available && tool.definition && matchesObservation(tool, policy))
}

function matchesObservation(tool: ObservedPolicyTool, policy?: ToolSelection) {
  return (
    policy?.selectedFingerprint === tool.fingerprint &&
    policy.selectedRevision === tool.observationRevision
  )
}

export function effectiveToolPolicy(
  mode: typeof accessModeSchema._output,
  tool: typeof connectionTool.$inferSelect,
  policy?: ToolRules,
) {
  if (!tool.available || !tool.definition) {
    return { allowed: false, reason: 'unavailable' }
  }

  return effectiveObservedToolPolicy(mode, tool, policy)
}

export function effectiveObservedToolPolicy(
  mode: typeof accessModeSchema._output,
  tool: ObservedPolicyTool,
  policy?: ToolRules,
) {
  if (policy?.blocked) {
    return { allowed: false, reason: 'blocked' }
  }

  if (mode === 'all') {
    return { allowed: true, reason: 'all-tools' }
  }

  if (mode === 'selected' && matchesObservation(tool, policy)) {
    return { allowed: true, reason: 'selected' }
  }

  if (
    mode === 'read-only' &&
    effectiveClassification({ ...tool, available: true }).value === 'read-only'
  ) {
    return { allowed: true, reason: 'owner-read-only' }
  }

  return {
    allowed: false,
    reason: mode === 'selected' ? 'not-selected' : 'not-read-only',
  }
}

export function observedTool(tool: typeof connectionTool.$inferSelect) {
  return {
    id: tool.id,
    name: tool.name,
    available: tool.available,
    fingerprint: tool.fingerprint,
    reason: tool.reason,
    credentialId: tool.credentialId,
    observationRevision: tool.observationRevision,
    classificationRevision: tool.classificationRevision,
    classification: effectiveClassification(tool),
    definitionJson: tool.definition,
  }
}
