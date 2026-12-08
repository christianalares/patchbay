import { createHash } from 'node:crypto'
import {
  type clientConsentConnectionsSchema,
  type clientConsentToolChoicesSchema,
  clientGrantSaveSchema,
  clientGrantTargetSchema,
  clientGrantToolLimit,
  restoredGrantSelectionsSchema,
} from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import { z } from 'zod'
import { bundledWorkspaceProviderId } from './catalog-seed.js'
import { effectiveObservedToolPolicy } from './tool-policy.js'

type ClientConsentToolChoices = typeof clientConsentToolChoicesSchema._output
type ClientGrantConnection = Omit<(typeof clientConsentConnectionsSchema._output)[number], 'tools'>
type Selections = typeof restoredGrantSelectionsSchema._output
export type ClientConnectionGrants = Record<string, Selections | null>

function clientGrantToolCount(grants: ClientConnectionGrants) {
  return Object.values(grants).reduce((count, selections) => {
    return count + Object.keys(selections ?? {}).length
  }, 0)
}

export const restoredClientConnectionGrantsSchema = z
  .record(z.uuid(), restoredGrantSelectionsSchema.nullable())
  .refine((grants) => clientGrantToolCount(grants) <= clientGrantToolLimit)

export function workspaceClientGrantRemovals(
  workspaceId: string,
  connections: { id: string }[],
  authorizations: { id: string; connectionGrants: ClientConnectionGrants | null }[],
) {
  const connectionIds = new Set(connections.map(({ id }) => id))
  const grantUpdates: { id: string; connectionGrants: ClientConnectionGrants }[] = []
  const workspaceExclusions: { authorizationId: string; workspaceId: string; enabled: false }[] = []

  for (const { id, connectionGrants } of authorizations) {
    if (connectionGrants === null) {
      // Retained Clients keep their Workspace defaults. An exclusion overrides those on rejoining.
      workspaceExclusions.push({ authorizationId: id, workspaceId, enabled: false })
      continue
    }

    const entries = Object.entries(connectionGrants)
    const remaining = entries.filter(([connectionId]) => !connectionIds.has(connectionId))
    if (remaining.length !== entries.length) {
      grantUpdates.push({ id, connectionGrants: Object.fromEntries(remaining) })
    }
  }

  return { grantUpdates, workspaceExclusions }
}

type ClientGrantTool = {
  connectionId: string
  connectionName: string
  workspaceId: string
  workspaceName: string | null
  provider: Parameters<typeof bundledWorkspaceProviderId>[0]
  toolId: string
  toolName: string
  memberId: string | null
  memberMode: Parameters<typeof effectiveObservedToolPolicy>[0] | null
  selectedFingerprint: string | null
  selectedRevision: number | null
} & Parameters<typeof effectiveObservedToolPolicy>[1]

export function eligibleClientGrantTool(tool: ClientGrantTool) {
  return !tool.memberMode || effectiveObservedToolPolicy(tool.memberMode, tool, tool).allowed
}

export function consentConnections(rows: ClientGrantTool[]) {
  const connections = new Map<string, (typeof clientConsentConnectionsSchema._output)[number]>()

  for (const row of rows) {
    let entry = connections.get(row.connectionId)

    if (!entry) {
      entry = {
        id: row.connectionId,
        name: row.connectionName,
        workspaceId: row.workspaceId,
        workspaceName: row.workspaceName,
        bundledProviderId: bundledWorkspaceProviderId(row.provider) ?? null,
        tools: [],
      }
      connections.set(row.connectionId, entry)
    }

    entry.tools.push({ id: row.toolId, name: row.toolName, revision: row.observationRevision })
  }

  return [...connections.values()]
}

export function selectedClientConnectionGrants(
  tools: ClientGrantTool[],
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

export function parseClientGrantChange(input: unknown) {
  const parsed = clientGrantSaveSchema.safeParse(input)

  if (!parsed.success) {
    throw new OperationError('INPUT_INVALID', 'Review the Client grant and submit it again.')
  }

  const { changes, ...target } = parsed.data
  const additions: ClientConsentToolChoices = {}
  const removals: string[] = []

  for (const [id, change] of Object.entries(changes)) {
    if (change.selected) {
      additions[id] = change.revision
    } else {
      removals.push(id)
    }
  }

  return { ...target, additions, removals }
}

function grantRevision(selections: Selections | null | undefined) {
  // JSONB can return the same selections in a different key order.
  const saved =
    selections &&
    Object.entries(selections)
      .map(([id, { selectedFingerprint, selectedRevision }]) =>
        JSON.stringify([id, selectedFingerprint, selectedRevision]),
      )
      .sort()

  return createHash('sha256')
    .update(saved?.join('\n') ?? (selections === null ? 'empty' : 'missing'))
    .digest('hex')
}

export function clientGrantEditor(
  clients: { id: string; label: string; connectionGrants: ClientConnectionGrants | null }[],
  tools: ClientGrantTool[],
  scope: 'client' | 'connection',
  pausedConnections: ClientGrantConnection[] = [],
) {
  const connections = consentConnections(tools)
  const membershipByConnection = new Map(
    tools.map(({ connectionId, memberId }) => [connectionId, memberId]),
  )
  const available = new Map(tools.map((tool) => [tool.toolId, tool]))
  const pausedIds = new Set(pausedConnections.map(({ id }) => id))

  return {
    connections,
    clients: clients.flatMap(({ id, label, connectionGrants }) => {
      if (connectionGrants === null) {
        return []
      }

      const grants = connections.map(({ id: connectionId }) => {
        const memberId = membershipByConnection.get(connectionId)
        const saved = connectionGrants[connectionId]
        const selected: string[] = []
        const unavailableToolIds: string[] = []

        for (const [toolId, selection] of Object.entries(saved ?? {})) {
          const tool = available.get(toolId)
          if (
            tool?.connectionId === connectionId &&
            effectiveObservedToolPolicy('selected', tool, selection).allowed
          ) {
            selected.push(toolId)
          } else {
            unavailableToolIds.push(toolId)
          }
        }

        return {
          connectionId,
          saved: saved !== undefined,
          revision: grantRevision(saved),
          ...(memberId && { memberId }),
          selected,
          unavailableToolIds,
        }
      })
      const unavailableGrants =
        scope === 'client'
          ? Object.entries(connectionGrants)
              .filter(([id]) => !membershipByConnection.has(id) && !pausedIds.has(id))
              .map(([connectionId, saved]) => ({
                connectionId,
                revision: grantRevision(saved),
                unavailableToolIds: Object.keys(saved ?? {}),
              }))
          : []

      const pausedGrants = pausedConnections.flatMap((connection) => {
        const saved = connectionGrants[connection.id]
        return saved !== undefined
          ? [
              {
                connection,
                revision: grantRevision(saved),
                savedToolCount: Object.keys(saved ?? {}).length,
              },
            ]
          : []
      })

      return [{ id, label, grants, pausedGrants, unavailableGrants }]
    }),
  }
}

function clientGrantChanged() {
  return new OperationError(
    'CLIENT_GRANT_CHANGED',
    'This Client grant changed. Refresh access and review your selection.',
  )
}

export function updateClientConnectionGrant(
  grants: ClientConnectionGrants,
  {
    connectionId,
    revision,
    memberId,
    additions,
    removals,
  }: ReturnType<typeof parseClientGrantChange>,
  tools: ClientGrantTool[],
) {
  const current = grants[connectionId]
  const existing = current ?? {}

  if (revision !== grantRevision(current) || removals.some((id) => !Object.hasOwn(existing, id))) {
    throw clientGrantChanged()
  }

  const checked = selectedClientConnectionGrants(tools, additions)[connectionId] ?? {}
  const adding = Object.keys(additions).length > 0
  const liveMemberId =
    tools.find((tool) => tool.connectionId === connectionId)?.memberId ?? undefined
  // A new membership must invalidate an old addition even when the saved selections match.
  if (adding && memberId !== liveMemberId) {
    throw clientGrantChanged()
  }

  const selections = { ...existing, ...checked }

  for (const id of removals) {
    delete selections[id]
  }

  // An explicitly empty grant is dashboard-only. Empty objects from cutover preserve legacy inventory.
  const next = { ...grants, [connectionId]: Object.keys(selections).length > 0 ? selections : null }

  const total = clientGrantToolCount(next)
  if (adding && total > clientGrantToolLimit) {
    throw new OperationError('CLIENT_GRANT_LIMIT', 'A Client can have access to up to 4,096 tools.')
  }

  return next
}

export function parseClientGrantRemoval(input: unknown) {
  const parsed = clientGrantTargetSchema.safeParse(input)
  if (!parsed.success) {
    throw new OperationError('INPUT_INVALID', 'Review the Client grant before removing it.')
  }

  return parsed.data
}

export function removeClientConnectionGrant(
  grants: ClientConnectionGrants,
  { connectionId, revision }: ReturnType<typeof parseClientGrantRemoval>,
) {
  const { [connectionId]: current, ...remaining } = grants
  if (current === undefined || revision !== grantRevision(current)) {
    throw clientGrantChanged()
  }

  return remaining
}
