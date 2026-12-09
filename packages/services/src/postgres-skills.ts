import { randomUUID } from 'node:crypto'
import {
  type SkillAccess,
  type SkillSummary,
  type skillCreateInputSchema,
  type skillGetInputSchema,
  skillLibraryInputSchema,
} from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import { and, eq, sql } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import type { ConsumerToolAuthority } from './consumer-tools.js'
import { toolUnavailable } from './consumer-tools.js'
import type { PostgresDatabase } from './postgres-database.js'
import { personalSkill, userClientSkillAccess } from './postgres-schema.js'
import { readSkillFile, validateSkillBundle } from './skill-bundles.js'
import type { UserClientAuthority } from './user-client-authorizations.js'

const skillSummaryColumns = {
  skillId: personalSkill.id,
  workspaceId: personalSkill.workspaceId,
  name: personalSkill.name,
  description: personalSkill.description,
  revision: personalSkill.revision,
  enabled: personalSkill.enabled,
}

function catalog(db: NodePgDatabase, workspaceId: string) {
  return db
    .select(skillSummaryColumns)
    .from(personalSkill)
    .where(and(eq(personalSkill.workspaceId, workspaceId), eq(personalSkill.enabled, true)))
    .orderBy(personalSkill.id)
}

async function readBundle(db: NodePgDatabase, workspaceId: string, skillId: string) {
  const [skill] = await db
    .select({ ...skillSummaryColumns, files: personalSkill.files })
    .from(personalSkill)
    .where(
      and(
        eq(personalSkill.id, skillId),
        eq(personalSkill.workspaceId, workspaceId),
        eq(personalSkill.enabled, true),
      ),
    )
  return skill
}

type SkillScope = Pick<ConsumerToolAuthority, 'dashboardOrigin'> & { workspaceId: string }

export async function savedSkillAccess(
  db: NodePgDatabase,
  authorizationId: string,
  workspaceId: string,
): Promise<SkillAccess> {
  const [record] = await db
    .select({ access: userClientSkillAccess.access })
    .from(userClientSkillAccess)
    .where(
      and(
        eq(userClientSkillAccess.authorizationId, authorizationId),
        eq(userClientSkillAccess.workspaceId, workspaceId),
      ),
    )
  return record?.access ?? 'none'
}

export async function saveSkillAccess(
  db: NodePgDatabase,
  authorizationId: string,
  workspaceId: string,
  access: SkillAccess,
) {
  if (access === 'none') {
    await db
      .delete(userClientSkillAccess)
      .where(
        and(
          eq(userClientSkillAccess.authorizationId, authorizationId),
          eq(userClientSkillAccess.workspaceId, workspaceId),
        ),
      )
    return
  }
  await db
    .insert(userClientSkillAccess)
    .values({ authorizationId, workspaceId, access })
    .onConflictDoUpdate({
      target: [userClientSkillAccess.authorizationId, userClientSkillAccess.workspaceId],
      set: { access },
    })
}

function linkSkill(skill: Omit<SkillSummary, 'dashboardUrl'>, origin: string): SkillSummary {
  return { ...skill, dashboardUrl: new URL(`/skills/${skill.skillId}`, origin).href }
}

export async function listClientSkills(db: NodePgDatabase, scope: SkillScope) {
  const entries = await catalog(db, scope.workspaceId)
  return entries.map((entry) => linkSkill(entry, scope.dashboardOrigin))
}

export async function getClientSkill(
  db: NodePgDatabase,
  scope: SkillScope,
  { skillId, revision }: typeof skillGetInputSchema._output,
) {
  const saved = await readBundle(db, scope.workspaceId, skillId)
  if (!saved) {
    throw toolUnavailable()
  }
  if (saved.revision !== revision) {
    throw new OperationError(
      'SKILL_REVISION_CHANGED',
      'The skill changed. List skills for its current revision.',
    )
  }
  const { files, ...skill } = saved
  return { ...linkSkill(skill, scope.dashboardOrigin), files: files.map(readSkillFile) }
}

export async function createClientSkill(
  db: NodePgDatabase,
  scope: SkillScope,
  { files }: typeof skillCreateInputSchema._output,
  assertCurrent: () => void,
) {
  const bundle = await validateSkillBundle(files)
  assertCurrent()
  const [saved] = await db
    .insert(personalSkill)
    .values({
      ...bundle,
      id: randomUUID(),
      workspaceId: scope.workspaceId,
      revision: 1,
      enabled: true,
    })
    .onConflictDoNothing({
      target: [personalSkill.workspaceId, personalSkill.name],
      where: sql`${personalSkill.enabled}`,
    })
    .returning(skillSummaryColumns)
  assertCurrent()
  if (!saved) {
    throw new OperationError(
      'SKILL_NAME_CONFLICT',
      'That skill name is already in use. Ask the User to choose a different name.',
    )
  }
  return linkSkill(saved, scope.dashboardOrigin)
}

export function createPostgresSkills(storage: PostgresDatabase) {
  return {
    library(authority: UserClientAuthority, input: unknown) {
      return storage.transaction(async (db) => {
        await authority.assert()
        const { personalId, skillId } = skillLibraryInputSchema.parse(input)
        if (personalId !== authority.personalId) {
          throw new OperationError(
            'UNAUTHORIZED',
            'Your GitHub session changed. Sign in again to see your Skills.',
          )
        }
        const skills = await catalog(db, authority.personalId)
        const bundle = skillId ? await readBundle(db, authority.personalId, skillId) : undefined
        if (skillId && !bundle) {
          throw new OperationError(
            'SKILL_UNAVAILABLE',
            'Skill not found in your Personal Workspace.',
          )
        }
        return {
          skills,
          files: bundle?.files.map(({ path, content }) => ({
            ...readSkillFile({ path, content }),
            size: Buffer.byteLength(content, 'base64'),
          })),
        }
      })
    },
  }
}
