import type {
  clientConsentConnectionsSchema,
  clientConsentToolChoicesSchema,
  restoredGrantSelectionsSchema,
} from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import { effectiveObservedToolPolicy } from './tool-policy.js'

type ClientConsentToolChoices = typeof clientConsentToolChoicesSchema._output
export type ClientConnectionGrants = Record<string, typeof restoredGrantSelectionsSchema._output>

type ConsentTool = {
  connectionId: string
  connectionName: string
  workspaceName: string | null
  toolId: string
  toolName: string
  memberMode: Parameters<typeof effectiveObservedToolPolicy>[0] | null
  selectedFingerprint: string | null
  selectedRevision: number | null
} & Parameters<typeof effectiveObservedToolPolicy>[1]

export function eligibleConsentTool(tool: ConsentTool) {
  return !tool.memberMode || effectiveObservedToolPolicy(tool.memberMode, tool, tool).allowed
}

export function consentConnections(rows: ConsentTool[]) {
  const connections = new Map<string, (typeof clientConsentConnectionsSchema._output)[number]>()

  for (const row of rows) {
    const entry = connections.get(row.connectionId) ?? {
      id: row.connectionId,
      name: row.connectionName,
      workspaceName: row.workspaceName,
      tools: [],
    }
    entry.tools.push({ id: row.toolId, name: row.toolName, revision: row.observationRevision })
    connections.set(row.connectionId, entry)
  }

  return [...connections.values()]
}

export function selectedClientConnectionGrants(
  tools: ConsentTool[],
  choices: ClientConsentToolChoices,
) {
  const available = new Map(tools.map((tool) => [tool.toolId, tool]))
  const grants: ClientConnectionGrants = {}

  for (const [id, revision] of Object.entries(choices)) {
    const tool = available.get(id)

    if (!tool?.fingerprint || tool.observationRevision !== revision) {
      throw new OperationError(
        'CLIENT_CONSENT_TOOLS_CHANGED',
        'The available tools changed. Reload this page and review your selection.',
      )
    }

    const selections = grants[tool.connectionId] ?? {}
    selections[id] = {
      selectedFingerprint: tool.fingerprint,
      selectedRevision: tool.observationRevision,
    }
    grants[tool.connectionId] = selections
  }

  return grants
}
