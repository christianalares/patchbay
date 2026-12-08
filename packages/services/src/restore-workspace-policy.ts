import type { RestoredWorkspacePolicy, RestoreReport } from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import { canonical, digest } from './catalog-validation.js'
import { effectiveClassification } from './tool-policy.js'

type WorkspacePolicyRows = {
  workspaces: Pick<RestoredWorkspacePolicy, 'id' | 'name'>[]
  members: (RestoredWorkspacePolicy['members'][number] & { workspaceId: string })[]
  bots?: (RestoredWorkspacePolicy['bots'][number] & { workspaceId: string })[]
  connections: (Pick<RestoredWorkspacePolicy['connections'][number], 'id' | 'name'> & {
    workspaceId: string | null
  })[]
  tools: (Parameters<typeof effectiveClassification>[0] & {
    connectionId: string
    id: string
    name: string
  })[]
  grants: (RestoredWorkspacePolicy['grants'][number] & { workspaceId: string | null })[]
}

export function workspacePoliciesFromRows(rows: WorkspacePolicyRows) {
  const policies = new Map<string, RestoredWorkspacePolicy>()
  for (const scope of rows.workspaces) {
    policies.set(scope.id, {
      ...scope,
      state: 'review-required',
      members: [],
      bots: [],
      connections: [],
      grants: [],
    })
  }
  for (const { workspaceId, ...member } of rows.members) {
    policies.get(workspaceId)?.members.push(member)
  }
  for (const { workspaceId, ...saved } of rows.bots ?? []) {
    policies.get(workspaceId)?.bots.push(saved)
  }

  const connections = new Map<string, RestoredWorkspacePolicy['connections'][number]>()
  for (const { workspaceId, ...saved } of rows.connections) {
    const policy = workspaceId && policies.get(workspaceId)
    if (policy) {
      const archived = { ...saved, tools: [] }
      policy.connections.push(archived)
      connections.set(saved.id, archived)
    }
  }
  for (const tool of rows.tools) {
    connections.get(tool.connectionId)?.tools.push({
      id: tool.id,
      name: tool.name,
      classification: effectiveClassification(tool).value,
      available: tool.available,
    })
  }
  for (const { workspaceId, ...grant } of rows.grants) {
    if (workspaceId) {
      policies.get(workspaceId)?.grants.push(grant)
    }
  }

  return [...policies.values()]
}

export function stoppedWorkspacePolicy(
  report: RestoreReport | null,
  id: string,
  acknowledgment?: string,
) {
  const policies = report?.collaborative?.workspaces ?? []
  const index = policies.findIndex((saved) => saved.id === id)
  const policy = policies[index]

  if (!report || !policy) {
    throw new OperationError(
      'WORKSPACE_UNAVAILABLE',
      'Choose a Shared Workspace from this installation’s restore report.',
    )
  }

  const { exportTime, installationId, restoredAt } = report
  const acknowledgmentDigest = digest(canonical([installationId, exportTime, restoredAt, policy]))
  if (acknowledgment !== undefined) {
    if (policy.state !== 'review-required' || acknowledgmentDigest !== acknowledgment) {
      throw new OperationError(
        'RESTORE_REVIEW_REQUIRED',
        'Inspect the pending archived Workspace policy and acknowledge its current digest.',
      )
    }
  }

  return {
    index,
    policy,
    receipt: {
      installationId,
      exportTime,
      restoredAt,
      policy: acknowledgment === undefined ? policy : { ...policy, state: 'reviewed' as const },
      ...(policy.state === 'review-required' && acknowledgment === undefined
        ? { acknowledgmentDigest }
        : {}),
    },
  }
}

export function assertMatchingWorkspacePolicy(
  archived: RestoredWorkspacePolicy,
  current: RestoredWorkspacePolicy | undefined,
) {
  if (canonical(current ?? null) !== canonical(archived)) {
    throw new OperationError(
      'RESTORE_REVIEW_REQUIRED',
      'The saved Workspace differs from its archived policy. Review a matching restored copy before enabling access.',
    )
  }
}
