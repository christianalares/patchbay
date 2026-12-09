import { randomUUID } from 'node:crypto'
import {
  dashboardSkillDeleteSchema,
  dashboardSkillSetStatusSchema,
  localSkillName,
  type SkillAccess,
  type SkillSummary,
  type skillCreateInputSchema,
  type skillGetInputSchema,
  skillLibraryInputSchema,
  type skillSetStatusInputSchema,
  type skillUpdateInputSchema,
} from '@patchbay/contracts'
import { OperationError, tryCatch } from '@patchbay/utils'
import { and, eq, sql } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { DatabaseError } from 'pg'
import type { ConsumerToolAuthority } from './consumer-tools.js'
import { toolUnavailable } from './consumer-tools.js'
import type { PostgresDatabase } from './postgres-database.js'
import { personalSkill, userClientSkillAccess } from './postgres-schema.js'
import {
  readSkillLocalSyncPrefix,
  setSkillLocalSyncPrefix,
} from './postgres-skill-local-sync-prefix.js'
import { prepareSkillViewerFiles, readSkillFile, validateSkillBundle } from './skill-bundles.js'
import type { UserClientAuthority } from './user-client-authorizations.js'

const skillSummaryColumns = {
  skillId: personalSkill.id,
  workspaceId: personalSkill.workspaceId,
  name: personalSkill.name,
  description: personalSkill.description,
  revision: personalSkill.revision,
  enabled: personalSkill.enabled,
}

function catalog(db: NodePgDatabase, workspaceId: string, enabled: boolean) {
  return db
    .select(skillSummaryColumns)
    .from(personalSkill)
    .where(and(eq(personalSkill.workspaceId, workspaceId), eq(personalSkill.enabled, enabled)))
    .orderBy(personalSkill.id)
}

function skillIdentity(workspaceId: string, skillId: string) {
  return and(eq(personalSkill.workspaceId, workspaceId), eq(personalSkill.id, skillId))
}

async function readBundle(
  db: NodePgDatabase,
  workspaceId: string,
  skillId: string,
  enabled?: boolean,
) {
  const [skill] = await db
    .select({ ...skillSummaryColumns, files: personalSkill.files })
    .from(personalSkill)
    .where(
      and(
        skillIdentity(workspaceId, skillId),
        enabled === undefined ? undefined : eq(personalSkill.enabled, enabled),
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

function skillRevisionChanged() {
  return new OperationError(
    'SKILL_REVISION_CHANGED',
    'The skill changed. List skills for its current revision.',
  )
}

function skillNameConflict() {
  return new OperationError(
    'SKILL_NAME_CONFLICT',
    'That skill name is already in use. Ask the User to choose a different name.',
  )
}

function isEnabledSkillNameConflict(error: Error) {
  const cause = error.cause
  return (
    cause instanceof DatabaseError &&
    cause.code === '23505' &&
    cause.constraint === 'personal_skill_enabled_name'
  )
}

export async function listClientSkills(db: NodePgDatabase, scope: SkillScope, enabled: boolean) {
  const entries = await catalog(db, scope.workspaceId, enabled)
  return entries.map((entry) => linkSkill(entry, scope.dashboardOrigin))
}

export async function getClientSkill(
  db: NodePgDatabase,
  scope: SkillScope,
  { skillId, revision, status }: typeof skillGetInputSchema._output,
) {
  const saved = await readBundle(db, scope.workspaceId, skillId, status === 'enabled')
  if (!saved) {
    throw toolUnavailable()
  }
  if (saved.revision !== revision) {
    throw skillRevisionChanged()
  }
  const { files, ...skill } = saved
  return { ...linkSkill(skill, scope.dashboardOrigin), files: files.map(readSkillFile) }
}

export async function createClientSkill(
  db: NodePgDatabase,
  scope: SkillScope,
  { files, enabled }: typeof skillCreateInputSchema._output,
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
      enabled,
    })
    .onConflictDoNothing({
      target: [personalSkill.workspaceId, personalSkill.name],
      where: sql`${personalSkill.enabled}`,
    })
    .returning(skillSummaryColumns)
  assertCurrent()
  if (!saved) {
    throw skillNameConflict()
  }
  return linkSkill(saved, scope.dashboardOrigin)
}

export async function updateClientSkill(
  db: NodePgDatabase,
  scope: SkillScope,
  { skillId, revision, files }: typeof skillUpdateInputSchema._output,
  assertCurrent: () => void,
) {
  const skillInWorkspace = skillIdentity(scope.workspaceId, skillId)
  const [current] = await db
    .select({ ...skillSummaryColumns, files: personalSkill.files })
    .from(personalSkill)
    .where(skillInWorkspace)
    .for('update')
  if (!current) {
    throw toolUnavailable()
  }

  if (current.revision !== revision) {
    throw skillRevisionChanged()
  }

  const bundle = await validateSkillBundle(files)
  assertCurrent()
  const { files: currentFiles, ...currentSummary } = current
  const currentContents = new Map(currentFiles.map(({ path, content }) => [path, content]))
  if (
    currentFiles.length === bundle.files.length &&
    bundle.files.every(({ path, content }) => currentContents.get(path) === content)
  ) {
    return linkSkill(currentSummary, scope.dashboardOrigin)
  }

  const [error, updated] = await tryCatch(() => {
    return db
      .update(personalSkill)
      .set({ ...bundle, revision: revision + 1 })
      .where(and(skillInWorkspace, eq(personalSkill.revision, revision)))
      .returning(skillSummaryColumns)
  })
  assertCurrent()
  if (error) {
    if (isEnabledSkillNameConflict(error)) {
      throw skillNameConflict()
    }
    throw error
  }

  const [saved] = updated
  if (!saved) {
    throw skillRevisionChanged()
  }

  return linkSkill(saved, scope.dashboardOrigin)
}

async function setStoredSkillStatus(
  db: NodePgDatabase,
  workspaceId: string,
  { skillId, revision, enabled }: typeof skillSetStatusInputSchema._output,
  assertCurrent?: () => void,
) {
  const target = skillIdentity(workspaceId, skillId)
  const [current] = await db
    .select(skillSummaryColumns)
    .from(personalSkill)
    .where(target)
    .for('update')
  assertCurrent?.()
  if (!current) {
    return undefined
  }
  if (current.revision !== revision) {
    throw new OperationError(
      'SKILL_REVISION_CHANGED',
      'The skill changed. Check its current revision and try again.',
    )
  }
  if (current.enabled === enabled) {
    return current
  }

  const [error, saved] = await tryCatch(() => {
    return db
      .update(personalSkill)
      .set({ enabled, revision: revision + 1 })
      .where(target)
      .returning(skillSummaryColumns)
  })
  assertCurrent?.()
  if (error) {
    if (isEnabledSkillNameConflict(error)) {
      throw new OperationError(
        'SKILL_NAME_CONFLICT',
        'An enabled skill already uses this name. Choose a different name or disable the other skill before enabling this one.',
      )
    }
    throw error
  }

  return saved[0]
}

export async function setClientSkillStatus(
  db: NodePgDatabase,
  scope: SkillScope,
  input: typeof skillSetStatusInputSchema._output,
  assertCurrent: () => void,
) {
  const saved = await setStoredSkillStatus(db, scope.workspaceId, input, assertCurrent)
  if (!saved) {
    throw toolUnavailable()
  }
  return linkSkill(saved, scope.dashboardOrigin)
}

async function assertPersonalWorkspace(authority: UserClientAuthority, personalId: string) {
  await authority.assert()
  if (personalId !== authority.personalId) {
    throw new OperationError(
      'UNAUTHORIZED',
      'Your GitHub session changed. Sign in again to see your Skills.',
    )
  }
}

function skillUnavailable() {
  return new OperationError('SKILL_UNAVAILABLE', 'Skill not found in your Personal Workspace.')
}

export function createPostgresSkills(storage: PostgresDatabase) {
  return {
    setLocalSyncPrefix(authority: UserClientAuthority, input: unknown) {
      return setSkillLocalSyncPrefix(storage, authority, input)
    },
    library(authority: UserClientAuthority, input: unknown) {
      return storage.transaction(async (db) => {
        const { personalId, skillId, status } = skillLibraryInputSchema.parse(input)
        await assertPersonalWorkspace(authority, personalId)
        const bundle = skillId ? await readBundle(db, authority.personalId, skillId) : undefined
        if (skillId && !bundle) {
          throw skillUnavailable()
        }
        const enabled = bundle?.enabled ?? status === 'enabled'
        const skills = await catalog(db, authority.personalId, enabled)
        const localSyncPrefix = await readSkillLocalSyncPrefix(db, authority.personalId)
        const authoredFiles = bundle?.files.map(readSkillFile)
        const selectedLocalName = bundle && localSkillName(bundle.name, localSyncPrefix)
        const files =
          authoredFiles && selectedLocalName
            ? await prepareSkillViewerFiles(authoredFiles, selectedLocalName)
            : authoredFiles

        return {
          status: enabled ? ('enabled' as const) : ('disabled' as const),
          skills: skills.map((skill) => {
            const localSyncName = localSkillName(skill.name, localSyncPrefix)
            return { ...skill, localSyncName, displayName: localSyncName ?? skill.name }
          }),
          localSyncPrefix,
          files: files?.map((file) => {
            return { ...file, size: Buffer.byteLength(file.content, file.encoding) }
          }),
        }
      })
    },
    setStatus(authority: UserClientAuthority, input: unknown) {
      return storage.transaction(async (db) => {
        const { personalId, ...status } = dashboardSkillSetStatusSchema.parse(input)
        await assertPersonalWorkspace(authority, personalId)
        const saved = await setStoredSkillStatus(db, authority.personalId, status)
        if (!saved) {
          throw skillUnavailable()
        }
        return saved
      })
    },
    deleteSkill(authority: UserClientAuthority, input: unknown) {
      return storage.transaction(async (db) => {
        const { personalId, skillId, revision } = dashboardSkillDeleteSchema.parse(input)
        await assertPersonalWorkspace(authority, personalId)

        const [deleted] = await db
          .delete(personalSkill)
          .where(
            and(
              skillIdentity(authority.personalId, skillId),
              eq(personalSkill.revision, revision),
              eq(personalSkill.enabled, false),
            ),
          )
          .returning({ skillId: personalSkill.id })

        if (!deleted) {
          throw new OperationError(
            'SKILL_REVISION_CHANGED',
            'The skill changed. Close this confirmation and review the current skill.',
          )
        }

        return deleted
      })
    },
  }
}
