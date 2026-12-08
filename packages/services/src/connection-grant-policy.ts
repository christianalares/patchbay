import type { connectionGrantPolicySchema } from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import type { connectionTool, memberConnectionGrant } from './postgres-schema.js'
import {
  effectiveClassification,
  effectiveToolPolicy,
  hasCurrentSelection,
  observedTool,
} from './tool-policy.js'

type GrantPolicy = Pick<
  typeof memberConnectionGrant.$inferSelect,
  'mode' | 'revision' | 'selections'
>
type ObservedTool = typeof connectionTool.$inferSelect

export function assertGrantRevision(current: GrantPolicy | undefined, revision: string | null) {
  if ((current?.revision ?? null) !== revision) {
    throw policyChanged()
  }
}

export function grantSelections(
  args: typeof connectionGrantPolicySchema._output,
  tools: ObservedTool[],
  current?: GrantPolicy,
) {
  const selections: GrantPolicy['selections'] = { ...current?.selections }
  if (args.mode !== 'selected' || args.changes.length === 0) {
    return selections
  }

  const byId = new Map(tools.map((tool) => [tool.id, tool]))
  for (const change of args.changes) {
    const tool = byId.get(change.toolId)

    if (
      !tool ||
      tool.fingerprint !== change.definitionFingerprint ||
      tool.observationRevision !== change.observationRevision
    ) {
      return null
    }

    if (!change.selected) {
      delete selections[tool.id]
    } else if (tool.available && tool.definition && tool.fingerprint) {
      selections[tool.id] = {
        selectedFingerprint: tool.fingerprint,
        selectedRevision: tool.observationRevision,
      }
    } else {
      return null
    }
  }

  return selections
}

export function summarizeGrantTool(tool: ObservedTool) {
  const { definitionJson: _definition, ...summary } = observedTool(tool)

  return summary
}

export function summarizeGrant(
  grant: GrantPolicy | null,
  tools: ObservedTool[],
  unavailable: boolean,
) {
  if (!grant) {
    return null
  }

  const allowedCount = unavailable
    ? 0
    : tools.filter((tool) => {
        return effectiveToolPolicy(grant.mode, tool, grant.selections[tool.id]).allowed
      }).length
  const selections = tools.flatMap((tool) => {
    const selection = grant.selections[tool.id]

    return selection ? [{ toolId: tool.id, current: hasCurrentSelection(tool, selection) }] : []
  })

  return {
    mode: grant.mode,
    revision: grant.revision,
    allowedCount,
    reviewRequired:
      grant.mode === 'selected'
        ? selections.some((selection) => !selection.current)
        : grant.mode === 'read-only' &&
          tools.some((tool) => {
            const saved = effectiveClassification(tool).saved

            return saved?.state === 'invalidated' && saved.value === 'read-only'
          }),
    selections,
  }
}

export function policyChanged() {
  return new OperationError(
    'TOOL_POLICY_CHANGED',
    'The grant or tool definition changed. Refresh access and review it before trying again.',
  )
}
