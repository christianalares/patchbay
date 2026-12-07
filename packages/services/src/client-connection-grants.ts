import type {
  clientConsentToolChoicesSchema,
  restoredGrantSelectionsSchema,
} from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'

export type ClientConsentToolChoices = typeof clientConsentToolChoicesSchema._output
export type ClientConnectionGrants = Record<string, typeof restoredGrantSelectionsSchema._output>

type ConsentTool = {
  connectionId: string
  connectionName: string
  toolId: string
  toolName: string
  revision: number
  fingerprint: string | null
}

export function consentConnections(rows: ConsentTool[]) {
  const connections = new Map<
    string,
    { id: string; name: string; tools: { id: string; name: string; revision: number }[] }
  >()
  for (const row of rows) {
    const entry = connections.get(row.connectionId) ?? {
      id: row.connectionId,
      name: row.connectionName,
      tools: [],
    }
    entry.tools.push({ id: row.toolId, name: row.toolName, revision: row.revision })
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
    if (!tool?.fingerprint || tool.revision !== revision) {
      throw new OperationError(
        'CLIENT_CONSENT_TOOLS_CHANGED',
        'The available tools changed. Reload this page and review your selection.',
      )
    }

    const selections = grants[tool.connectionId] ?? {}
    selections[id] = {
      selectedFingerprint: tool.fingerprint,
      selectedRevision: tool.revision,
    }
    grants[tool.connectionId] = selections
  }

  return grants
}
