import { type RestoredWorkspacePolicy, restoreReportSchema } from '@patchbay/contracts'
import { eq, sql } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import {
  collaborativeMember,
  collaborativeOrganization,
  collaborativeUser,
  connection,
  connectionTool,
  memberConnectionGrant,
  restoreState,
  workspace,
} from './postgres-schema.js'
import { effectiveClassification } from './tool-policy.js'

const connectionRepairSchema = restoreReportSchema.shape.connections.element

export async function postgresRestoreReport(db: NodePgDatabase) {
  const [record] = await db.select().from(restoreState)
  return record ? restoreReportSchema.parse(record.value) : null
}

export function postgresWorkspaceReviewed(id: typeof workspace.id | string) {
  return sql`NOT EXISTS (
    SELECT 1 FROM ${restoreState},
      jsonb_array_elements(${restoreState.value}->'collaborative'->'workspaces') AS policy
    WHERE policy->>'id' = ${id} AND policy->>'state' = 'review-required'
  )`
}

export async function postgresConnectionRepair(db: NodePgDatabase, id: string) {
  const {
    rows: [row],
  } = await db.execute<{ value: unknown }>(sql`
    SELECT entry.value FROM ${restoreState},
      jsonb_array_elements(${restoreState.value}->'connections') AS entry
    WHERE entry.value->>'id' = ${id}
  `)
  return row ? connectionRepairSchema.parse(row.value) : null
}

export async function setPostgresConnectionRepair(
  db: NodePgDatabase,
  id: string,
  from: 'review-required' | 'test-required',
  to: 'test-required' | 'repaired',
) {
  const { rowCount } = await db.execute(sql`
    UPDATE ${restoreState}
    SET value = jsonb_set(${restoreState.value}, ARRAY['connections', (entry.ordinality - 1)::text, 'state'], to_jsonb(${to}::text))
    FROM ${restoreState} AS saved,
      jsonb_array_elements(saved.value->'connections') WITH ORDINALITY AS entry(value, ordinality)
    WHERE ${restoreState.singleton} = saved.singleton
      AND entry.value->>'id' = ${id} AND entry.value->>'state' = ${from}
  `)
  return rowCount === 1
}

export async function archivedPostgresWorkspacePolicies(db: NodePgDatabase, id?: string) {
  const scopes = await db
    .select({ id: workspace.id, name: collaborativeOrganization.name })
    .from(workspace)
    .innerJoin(
      collaborativeOrganization,
      eq(collaborativeOrganization.id, workspace.organizationId),
    )
    .where(id === undefined ? undefined : eq(workspace.id, id))
    .orderBy(workspace.id)
  const policies = new Map<string, RestoredWorkspacePolicy>(
    scopes.map((scope) => [
      scope.id,
      {
        ...scope,
        state: 'review-required',
        members: [],
        bots: [],
        connections: [],
        grants: [],
      },
    ]),
  )
  for (const { workspaceId, ...member } of await db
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
    .where(id === undefined ? undefined : eq(workspace.id, id))
    .orderBy(collaborativeMember.id)) {
    policies.get(workspaceId)?.members.push(member)
  }
  const archived = new Map<string, RestoredWorkspacePolicy['connections'][number]>()
  for (const { workspaceId, ...saved } of await db
    .select({ workspaceId: connection.workspaceId, id: connection.id, name: connection.name })
    .from(connection)
    .where(id === undefined ? undefined : eq(connection.workspaceId, id))
    .orderBy(connection.id)) {
    const policy = workspaceId && policies.get(workspaceId)
    if (policy) {
      const snapshot = { ...saved, tools: [] }
      policy.connections.push(snapshot)
      archived.set(saved.id, snapshot)
    }
  }
  const target = id === undefined ? undefined : eq(connection.workspaceId, id)
  for (const { tool } of await db
    .select({ tool: connectionTool })
    .from(connectionTool)
    .innerJoin(connection, eq(connection.id, connectionTool.connectionId))
    .where(target)
    .orderBy(connectionTool.id)) {
    archived.get(tool.connectionId)?.tools.push({
      id: tool.id,
      name: tool.name,
      classification: effectiveClassification(tool).value,
      available: tool.available,
    })
  }
  for (const { workspaceId, ...grant } of await db
    .select({
      workspaceId: connection.workspaceId,
      connectionId: memberConnectionGrant.connectionId,
      subjectId: memberConnectionGrant.memberId,
      mode: memberConnectionGrant.mode,
      selections: memberConnectionGrant.selections,
    })
    .from(memberConnectionGrant)
    .innerJoin(connection, eq(connection.id, memberConnectionGrant.connectionId))
    .where(target)
    .orderBy(memberConnectionGrant.connectionId, memberConnectionGrant.memberId)) {
    if (workspaceId) {
      policies.get(workspaceId)?.grants.push({ subjectKind: 'member', ...grant })
    }
  }

  return [...policies.values()]
}
