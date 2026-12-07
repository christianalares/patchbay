import type { RestoredWorkspacePolicy, RestoreReport } from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import { asc, eq } from 'drizzle-orm'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { canonical, digest } from './catalog-validation.js'
import { bot, botConnectionGrant } from './legacy-sqlite-bots.js'
import { restoreReport } from './restore-repairs.js'
import {
  collaborativeMember,
  collaborativeOrganization,
  collaborativeUser,
  connection,
  connectionTool,
  memberConnectionGrant,
  workspace,
} from './schema.js'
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

export function archivedWorkspacePolicies(db: BetterSQLite3Database, hasLegacyBots = false) {
  const workspaces = db
    .select({ id: workspace.id, name: collaborativeOrganization.name })
    .from(workspace)
    .innerJoin(
      collaborativeOrganization,
      eq(workspace.organizationId, collaborativeOrganization.id),
    )
    .orderBy(asc(workspace.id))
    .all()
  const members = db
    .select({
      workspaceId: workspace.id,
      id: collaborativeMember.id,
      userId: collaborativeMember.userId,
      email: collaborativeUser.email,
      role: collaborativeMember.role,
    })
    .from(collaborativeMember)
    .innerJoin(workspace, eq(workspace.organizationId, collaborativeMember.organizationId))
    .innerJoin(collaborativeUser, eq(collaborativeUser.id, collaborativeMember.userId))
    .orderBy(asc(collaborativeMember.id))
    .all()
  const bots = hasLegacyBots ? db.select().from(bot).orderBy(asc(bot.id)).all() : []
  const connections = db
    .select({ id: connection.id, name: connection.name, workspaceId: connection.workspaceId })
    .from(connection)
    .orderBy(asc(connection.id))
    .all()
  const tools = db
    .select({
      connectionId: connectionTool.connectionId,
      id: connectionTool.id,
      name: connectionTool.name,
      available: connectionTool.available,
      fingerprint: connectionTool.fingerprint,
      observationRevision: connectionTool.observationRevision,
      ownerClassification: connectionTool.ownerClassification,
      classificationFingerprint: connectionTool.classificationFingerprint,
      classificationObservationRevision: connectionTool.classificationObservationRevision,
    })
    .from(connectionTool)
    .orderBy(asc(connectionTool.id))
    .all()
  const memberGrants = db
    .select({
      workspaceId: connection.workspaceId,
      connectionId: memberConnectionGrant.connectionId,
      subjectId: memberConnectionGrant.memberId,
      mode: memberConnectionGrant.mode,
      selections: memberConnectionGrant.selections,
    })
    .from(memberConnectionGrant)
    .innerJoin(connection, eq(connection.id, memberConnectionGrant.connectionId))
    .orderBy(asc(memberConnectionGrant.connectionId), asc(memberConnectionGrant.memberId))
    .all()
  const botGrants = hasLegacyBots
    ? db
        .select({
          workspaceId: connection.workspaceId,
          connectionId: botConnectionGrant.connectionId,
          subjectId: botConnectionGrant.botId,
          mode: botConnectionGrant.mode,
          selections: botConnectionGrant.selections,
        })
        .from(botConnectionGrant)
        .innerJoin(connection, eq(connection.id, botConnectionGrant.connectionId))
        .orderBy(asc(botConnectionGrant.connectionId), asc(botConnectionGrant.botId))
        .all()
    : []
  const grants = [
    ...memberGrants.map((row) => ({ ...row, subjectKind: 'member' as const })),
    ...botGrants.map((row) => ({ ...row, subjectKind: 'bot' as const })),
  ]

  return workspacePoliciesFromRows({ workspaces, members, bots, connections, tools, grants })
}

export function inspectRestoredWorkspacePolicy(
  db: BetterSQLite3Database,
  hasLegacyBots: boolean,
  id: string,
  acknowledgment?: string,
) {
  const inspected = stoppedWorkspacePolicy(restoreReport(db), id, acknowledgment)
  if (acknowledgment !== undefined) {
    assertMatchingWorkspacePolicy(
      inspected.policy,
      archivedWorkspacePolicies(db, hasLegacyBots).find((saved) => saved.id === id),
    )
  }

  return inspected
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
