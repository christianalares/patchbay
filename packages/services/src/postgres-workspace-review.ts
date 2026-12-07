import { restoreStoppedWorkspaceReviewSchema } from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import { eq, sql } from 'drizzle-orm'
import { incompleteState } from './installation-publication.js'
import { hasLegacyPostgresBots, hasPostgresRecoverySchema } from './postgres-migrations.js'
import {
  archivedPostgresWorkspacePolicies,
  postgresRestoreReport,
} from './postgres-recovery-state.js'
import { restoreState } from './postgres-schema.js'
import {
  assertMatchingWorkspacePolicy,
  stoppedWorkspacePolicy,
} from './restore-workspace-policy.js'
import { openStoppedPostgres } from './stopped-postgres.js'

export async function reviewStoppedPostgresWorkspace(
  directory: string,
  connectionString: string,
  input: unknown,
  environmentKey?: Buffer,
) {
  const parsed = restoreStoppedWorkspaceReviewSchema.safeParse(input)
  if (!parsed.success) {
    throw new OperationError(
      'INPUT_INVALID',
      'Use backup review-workspace with a Shared Workspace ID and its exact optional acknowledgment digest.',
    )
  }

  const signal = AbortSignal.timeout(180_000)
  const source = await openStoppedPostgres(directory, connectionString, signal, environmentKey)
  const { workspaceId, acknowledgment } = parsed.data
  try {
    return await source.database.transaction(async (db) => {
      await db.execute(
        acknowledgment === undefined
          ? sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY`
          : sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ`,
      )
      const { saved, migrations } = await source.verify(db)
      const report = hasPostgresRecoverySchema(migrations.length)
        ? await postgresRestoreReport(db)
        : null
      const { receipt, policy, index } = stoppedWorkspacePolicy(report, workspaceId, acknowledgment)
      if (receipt.installationId !== saved.installationId) {
        throw incompleteState()
      }

      if (acknowledgment !== undefined) {
        const [current] = await archivedPostgresWorkspacePolicies(
          db,
          hasLegacyPostgresBots(migrations.length),
          workspaceId,
        )
        assertMatchingWorkspacePolicy(policy, current)
        const path = ['collaborative', 'workspaces', String(index), 'state']
        const updated = await db
          .update(restoreState)
          .set({
            value: sql`jsonb_set(${restoreState.value}, ARRAY[${sql.join(
              path.map((part) => sql`${part}::text`),
              sql`, `,
            )}], '"reviewed"')`,
          })
          .where(eq(restoreState.singleton, 1))
        if (updated.rowCount !== 1) {
          throw incompleteState()
        }
      }

      return receipt
    })
  } finally {
    await source.close()
  }
}
