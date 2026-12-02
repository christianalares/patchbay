import { randomUUID } from 'node:crypto'
import {
  connectionAccessMatrixSchema,
  memberConnectionGrantSaveSchema,
  memberConnectionGrantTargetSchema,
} from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import { and, eq } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import {
  assertGrantRevision,
  grantSelections,
  policyChanged,
  summarizeGrant,
  summarizeGrantTool,
} from './connection-grant-policy.js'
import type { createConsumerCoordinator } from './consumer-coordinator.js'
import { type PostgresWorkspaceAuthority, requireWorkspaceAccess } from './postgres-auth.js'
import {
  connectionInWorkspace,
  connectionPaused,
  observedTools,
} from './postgres-connection-state.js'
import type { PostgresDatabase } from './postgres-database.js'
import { postgresConnectionRepair, postgresWorkspaceReviewed } from './postgres-recovery-state.js'
import {
  collaborativeMember,
  collaborativeUser,
  connection,
  memberConnectionGrant,
  workspace,
} from './postgres-schema.js'

export function currentMemberGrants(
  db: NodePgDatabase,
  userId: string,
  connectionId?: string,
  workspaceId?: string,
) {
  return db
    .select({ grant: memberConnectionGrant })
    .from(memberConnectionGrant)
    .innerJoin(connection, eq(connection.id, memberConnectionGrant.connectionId))
    .innerJoin(workspace, eq(workspace.id, connection.workspaceId))
    .innerJoin(
      collaborativeMember,
      and(
        eq(collaborativeMember.id, memberConnectionGrant.memberId),
        eq(collaborativeMember.organizationId, workspace.organizationId),
        eq(collaborativeMember.userId, userId),
        postgresWorkspaceReviewed(workspace.id),
      ),
    )
    .where(
      and(
        connectionId ? eq(connection.id, connectionId) : undefined,
        workspaceId ? eq(connection.workspaceId, workspaceId) : undefined,
      ),
    )
}

export function createPostgresMemberGrants(
  storage: PostgresDatabase,
  coordinator: ReturnType<typeof createConsumerCoordinator>,
) {
  function invalidGrant() {
    return new OperationError(
      'INPUT_INVALID',
      'Supply a current Workspace Member, access mode and any tool selections.',
    )
  }

  async function manage(authority: PostgresWorkspaceAuthority) {
    await authority.assertWorkspace('manage')
    const shared = await requireWorkspaceAccess(
      storage,
      authority.workspaceId,
      authority.userId,
      'manage',
    )
    if (!shared) {
      throw new OperationError('WORKSPACE_UNAVAILABLE', 'Shared Workspace not found.')
    }

    return shared.organizationId
  }

  function grantFilter(memberId: string, connectionId: string) {
    return and(
      eq(memberConnectionGrant.memberId, memberId),
      eq(memberConnectionGrant.connectionId, connectionId),
    )
  }

  async function requireTarget(
    db: NodePgDatabase,
    authority: PostgresWorkspaceAuthority,
    args: typeof memberConnectionGrantTargetSchema._output,
  ) {
    const organizationId = await manage(authority)
    await connectionInWorkspace(db, authority.workspaceId, args.connectionId)
    const [member] = await db
      .select({ id: collaborativeMember.id })
      .from(collaborativeMember)
      .where(
        and(
          eq(collaborativeMember.id, args.memberId),
          eq(collaborativeMember.organizationId, organizationId),
        ),
      )
    if (!member) {
      throw new OperationError(
        'WORKSPACE_MEMBER_UNAVAILABLE',
        'Refresh access to see current Workspace Members.',
      )
    }
    const [grant] = await db
      .select()
      .from(memberConnectionGrant)
      .where(grantFilter(args.memberId, args.connectionId))
    assertGrantRevision(grant, args.revision)
    return grant
  }

  return {
    matrix(authority: PostgresWorkspaceAuthority, input: unknown) {
      const parsed = connectionAccessMatrixSchema.safeParse(input)
      if (!parsed.success) {
        throw invalidGrant()
      }
      const { connectionId } = parsed.data

      return coordinator.run(async () => {
        const organizationId = await manage(authority)
        return storage.run(async (db) => {
          const saved = await connectionInWorkspace(db, authority.workspaceId, connectionId)
          const rows = await db
            .select({
              id: collaborativeMember.id,
              name: collaborativeUser.name,
              email: collaborativeUser.email,
              role: collaborativeMember.role,
              grant: memberConnectionGrant,
            })
            .from(collaborativeMember)
            .innerJoin(collaborativeUser, eq(collaborativeUser.id, collaborativeMember.userId))
            .leftJoin(
              memberConnectionGrant,
              and(
                eq(memberConnectionGrant.memberId, collaborativeMember.id),
                eq(memberConnectionGrant.connectionId, connectionId),
              ),
            )
            .where(eq(collaborativeMember.organizationId, organizationId))
            .orderBy(collaborativeUser.email, collaborativeMember.id)
          const tools = await observedTools(db, connectionId)
          const paused = await connectionPaused(db, saved)
          const repair = await postgresConnectionRepair(db, saved.id)
          const recoveryRequired = repair !== null && repair.state !== 'repaired'

          return {
            paused,
            recoveryRequired,
            members: rows.map(({ grant, ...member }) => ({
              ...member,
              grant: summarizeGrant(grant, tools, paused || recoveryRequired),
            })),
            tools: tools.map(summarizeGrantTool),
          }
        })
      })
    },
    save(authority: PostgresWorkspaceAuthority, input: unknown) {
      const parsed = memberConnectionGrantSaveSchema.safeParse(input)
      if (!parsed.success) {
        throw invalidGrant()
      }
      const args = parsed.data
      return coordinator.run(() =>
        storage.transaction(async (db) => {
          const current = await requireTarget(db, authority, args)
          const tools =
            args.mode === 'selected' && args.changes.length
              ? await observedTools(db, args.connectionId)
              : []
          const selections = grantSelections(args, tools, current)
          if (!selections) {
            throw policyChanged()
          }
          const policy = { mode: args.mode, revision: randomUUID(), selections }

          await db
            .insert(memberConnectionGrant)
            .values({
              memberId: args.memberId,
              connectionId: args.connectionId,
              ...policy,
            })
            .onConflictDoUpdate({
              target: [memberConnectionGrant.memberId, memberConnectionGrant.connectionId],
              set: policy,
            })
          return { saved: true }
        }),
      )
    },
    remove(authority: PostgresWorkspaceAuthority, input: unknown) {
      const parsed = memberConnectionGrantTargetSchema.safeParse(input)
      if (!parsed.success) {
        throw invalidGrant()
      }
      const args = parsed.data
      return coordinator.run(() =>
        storage.transaction(async (db) => {
          await requireTarget(db, authority, args)
          await db
            .delete(memberConnectionGrant)
            .where(grantFilter(args.memberId, args.connectionId))

          return { removed: true }
        }),
      )
    },
  }
}
