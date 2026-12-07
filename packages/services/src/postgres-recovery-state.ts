import { restoreReportSchema } from '@patchbay/contracts'
import { eq, type SQLWrapper, sql } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { bot, botConnectionGrant } from './legacy-postgres-bots.js'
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
import { workspacePoliciesFromRows } from './restore-workspace-policy.js'

const connectionRepairSchema = restoreReportSchema.shape.connections.element

export async function postgresRestoreReport(db: NodePgDatabase) {
  const [record] = await db.select().from(restoreState)
  return record ? restoreReportSchema.parse(record.value) : null
}

export function postgresWorkspaceReviewed(id: SQLWrapper | string) {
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

export function postgresUnrepairedConnectionIds() {
  return sql`
    SELECT repair.value->>'id'
    FROM ${restoreState}, jsonb_array_elements(${restoreState.value}->'connections') AS repair
    WHERE repair.value->>'id' IS NOT NULL
      AND repair.value->>'state' IS DISTINCT FROM 'repaired'
  `
}

export async function setPostgresConnectionRepair(
  db: NodePgDatabase,
  id: string,
  from: 'review-required' | 'test-required' | 'consent-required',
  to: 'test-required' | 'consent-required' | 'repaired',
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

export async function archivedPostgresWorkspacePolicies(
  db: NodePgDatabase,
  hasLegacyBots = false,
  id?: string,
) {
  const selected = id === undefined ? undefined : eq(workspace.id, id)
  const workspaces = await db
    .select({ id: workspace.id, name: collaborativeOrganization.name })
    .from(workspace)
    .innerJoin(
      collaborativeOrganization,
      eq(collaborativeOrganization.id, workspace.organizationId),
    )
    .where(selected)
    .orderBy(workspace.id)
  const members = await db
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
    .where(selected)
    .orderBy(collaborativeMember.id)
  const target = id === undefined ? undefined : eq(connection.workspaceId, id)
  const connections = await db
    .select({ workspaceId: connection.workspaceId, id: connection.id, name: connection.name })
    .from(connection)
    .where(target)
    .orderBy(connection.id)
  const tools = await db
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
    .innerJoin(connection, eq(connection.id, connectionTool.connectionId))
    .where(target)
    .orderBy(connectionTool.id)
  const grants = await db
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
    .orderBy(memberConnectionGrant.connectionId, memberConnectionGrant.memberId)
  const bots = hasLegacyBots
    ? await db
        .select()
        .from(bot)
        .where(id === undefined ? undefined : eq(bot.workspaceId, id))
        .orderBy(bot.id)
    : []
  const botGrants = hasLegacyBots
    ? await db
        .select({
          workspaceId: connection.workspaceId,
          connectionId: botConnectionGrant.connectionId,
          subjectId: botConnectionGrant.botId,
          mode: botConnectionGrant.mode,
          selections: botConnectionGrant.selections,
        })
        .from(botConnectionGrant)
        .innerJoin(connection, eq(connection.id, botConnectionGrant.connectionId))
        .where(target)
        .orderBy(botConnectionGrant.connectionId, botConnectionGrant.botId)
    : []

  return workspacePoliciesFromRows({
    workspaces,
    members,
    connections,
    tools,
    bots,
    grants: [
      ...grants.map((row) => ({ ...row, subjectKind: 'member' as const })),
      ...botGrants.map((row) => ({ ...row, subjectKind: 'bot' as const })),
    ],
  })
}
