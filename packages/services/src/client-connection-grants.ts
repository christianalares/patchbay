import { createHash } from 'node:crypto'
import {
  type clientConsentConnectionsSchema,
  type clientConsentToolChoicesSchema,
  clientGrantSaveSchema,
  clientGrantToolLimit,
  type restoredGrantSelectionsSchema,
} from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import { effectiveObservedToolPolicy } from './tool-policy.js'

type ClientConsentToolChoices = typeof clientConsentToolChoicesSchema._output
type Selections = typeof restoredGrantSelectionsSchema._output
export type ClientConnectionGrants = Record<string, Selections>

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

export function clientAuthorizationUnavailable() {
  return new OperationError(
    'CLIENT_AUTHORIZATION_UNAVAILABLE',
    'This Client Authorization is unavailable.',
  )
}

export function editableClientGrants(connectionGrants: ClientConnectionGrants | null) {
  if (connectionGrants === null) {
    throw clientAuthorizationUnavailable()
  }

  return connectionGrants
}

export function parseClientGrantChange(input: unknown) {
  const parsed = clientGrantSaveSchema.safeParse(input)

  if (!parsed.success) {
    throw new OperationError('INPUT_INVALID', 'Review the Client grant and submit it again.')
  }

  return parsed.data
}

function grantRevision(selections: Selections) {
  // PostgreSQL JSONB and SQLite JSON can return the same selections in different orders.
  const saved = Object.keys(selections)
    .sort()
    .map((id) => {
      const selection = selections[id]

      return [id, selection?.selectedFingerprint, selection?.selectedRevision]
    })

  return createHash('sha256').update(JSON.stringify(saved)).digest('hex')
}

export function clientGrantEditor(
  clients: { id: string; label: string; connectionGrants: ClientConnectionGrants | null }[],
  tools: ConsentTool[],
) {
  const connections = consentConnections(tools)
  const available = new Map(tools.map((tool) => [tool.toolId, tool]))

  return {
    connections,
    clients: clients.flatMap(({ id, label, connectionGrants }) => {
      if (connectionGrants === null) {
        return []
      }

      const grants = connections.map(({ id: connectionId }) => {
        const saved = connectionGrants[connectionId] ?? {}
        const ids = Object.keys(saved)
        const selected = ids.filter((toolId) => {
          const tool = available.get(toolId)

          return tool && effectiveObservedToolPolicy('selected', tool, saved[toolId]).allowed
        })

        return {
          connectionId,
          revision: grantRevision(saved),
          selected,
          unavailableCount: ids.length - selected.length,
        }
      })

      return [{ id, label, grants }]
    }),
  }
}

export function updateClientConnectionGrant(
  grants: ClientConnectionGrants,
  { connectionId, revision, changes }: typeof clientGrantSaveSchema._output,
  tools: ConsentTool[],
) {
  const current = grants[connectionId] ?? {}

  if (revision !== grantRevision(current)) {
    throw new OperationError(
      'CLIENT_GRANT_CHANGED',
      'This Client grant changed. Refresh access and review your selection.',
    )
  }

  const choices = Object.fromEntries(
    Object.entries(changes).map(([id, change]) => [id, change.revision]),
  )
  const checked = selectedClientConnectionGrants(tools, choices)[connectionId] ?? {}
  const selections = { ...current, ...checked }

  for (const [id, change] of Object.entries(changes)) {
    if (!change.selected) {
      delete selections[id]
    }
  }

  const next = { ...grants, [connectionId]: selections }

  if (Object.keys(selections).length === 0) {
    delete next[connectionId]
  }

  const total = Object.values(next).reduce((count, grant) => count + Object.keys(grant).length, 0)
  if (total > clientGrantToolLimit) {
    throw new OperationError('CLIENT_GRANT_LIMIT', 'A Client can have access to up to 4,096 tools.')
  }

  return next
}
