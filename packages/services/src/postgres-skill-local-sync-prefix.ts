import { skillLocalSyncPrefixInputSchema } from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import { and, eq } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import type { PostgresDatabase } from './postgres-database.js'
import { workspace } from './postgres-schema.js'
import type { UserClientAuthority } from './user-client-authorizations.js'

export async function readSkillLocalSyncPrefix(db: NodePgDatabase, personalId: string) {
  const [record] = await db
    .select({ prefix: workspace.skillLocalSyncPrefix })
    .from(workspace)
    .where(eq(workspace.id, personalId))

  return record?.prefix ?? null
}

export function setSkillLocalSyncPrefix(
  storage: PostgresDatabase,
  authority: UserClientAuthority,
  input: unknown,
) {
  return storage.transaction(async (db) => {
    await authority.assert()
    const { personalId, prefix } = skillLocalSyncPrefixInputSchema.parse(input)
    if (personalId !== authority.personalId) {
      throw new OperationError(
        'UNAUTHORIZED',
        'Your GitHub session changed. Sign in again to edit your Skills settings.',
      )
    }

    const [saved] = await db
      .update(workspace)
      .set({ skillLocalSyncPrefix: prefix })
      .where(and(eq(workspace.id, personalId), eq(workspace.personalOwnerId, authority.userId)))
      .returning({ prefix: workspace.skillLocalSyncPrefix })

    if (!saved) {
      throw new OperationError(
        'UNAUTHORIZED',
        'Only the Personal Workspace owner can change the Local sync prefix.',
      )
    }

    return saved
  })
}
