import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { OperationError, tryCatch } from '@patchbay/utils'
import { recoverSkillCycle } from './skill-sync-cycle.js'
import {
  changesSkillFiles,
  hashSyncBytes,
  type SkillActionEvidence,
  type SkillDirectoryIdentity,
  type SkillSyncCycle,
  type SkillSyncJournal,
  type SkillSyncManifest,
  type SkillWithdrawal,
  skillManifest,
  skillSyncCycleSchema,
  skillSyncJournalName,
  skillSyncJournalSchema,
  skillSyncManifestName,
  withSkillAction,
} from './skill-sync-evidence.js'
import { inspectPath, readSkillSyncFile, syncDirectory } from './skill-sync-files.js'
import type { PendingSkillAuthority, SkillAction } from './skill-sync-plan.js'
import {
  type AssertRoot,
  assertRecord,
  assertTreeIdentity,
  clearRecord,
  clearSkillTreeClaim,
  directoryIdentity,
  type ManifestState,
  manifestText,
  publishClaimedSkill,
  publishRecord,
  readSkillTreeClaim,
} from './skill-sync-record.js'
import {
  changedSkillPath,
  clearSkillTree,
  installedFilesMatch,
  publishedSkillMatches,
  publishNewSkill,
  retireSkill,
  stageSkill,
} from './skill-sync-tree.js'

function pendingPaths(stageId: string) {
  return {
    stage: `.patchbay-skills-stage-${stageId}`,
    backup: `.patchbay-skills-retired-${stageId}`,
    manifest: `.patchbay-skills-manifest-${stageId}`,
    journal: `.patchbay-skills-journal-${stageId}`,
    rollback: `.patchbay-skills-rollback-${stageId}`,
    restoring: `.patchbay-skills-restore-${stageId}`,
  }
}

export async function publishManifest(
  before: ManifestState,
  after: SkillSyncManifest,
  assertRoot: AssertRoot,
) {
  if (isDeepStrictEqual(before.manifest, after)) {
    return before
  }

  const text = manifestText(after)
  await publishRecord({
    path: skillSyncManifestName,
    text,
    previous: before.text,
    staged: `.patchbay-skills-record-${randomUUID()}`,
    assertRoot,
  })
  return { manifest: after, text }
}

async function liveAfterMatches({ before, after }: SkillActionEvidence) {
  if (before && before.path !== after?.path && (await inspectPath(before.path))) {
    return false
  }
  return !after || installedFilesMatch(after)
}

async function matchingPath(
  path: string,
  skill: NonNullable<SkillAction['before']>,
  expected: SkillDirectoryIdentity | null,
) {
  return (
    isDeepStrictEqual(directoryIdentity(path), expected) && (await installedFilesMatch(skill, path))
  )
}

async function observeAction(pending: SkillSyncJournal) {
  const { action, beforeTree, stageTree } = pending
  const { stage, backup, restoring } = pendingPaths(pending.stageId)
  const { before, after } = action
  if (!changesSkillFiles(action)) {
    const matches = await liveAfterMatches(action)
    return matches ? 'ready' : 'conflict'
  }

  if (after && !(await matchingPath(stage, after, stageTree))) {
    return 'conflict'
  }
  const backupExists = await inspectPath(backup)
  const retired = before && backupExists ? await matchingPath(backup, before, beforeTree) : false
  if (backupExists && !retired) {
    return 'conflict'
  }
  if (
    (!before || retired) &&
    (await liveAfterMatches(action)) &&
    (!after || (await publishedSkillMatches(stage, after)))
  ) {
    return 'applied'
  }
  if (retired && before) {
    if (!after || (after.path !== before.path && (await inspectPath(after.path)))) {
      return 'conflict'
    }
    if (!(await inspectPath(before.path))) {
      return 'retired'
    }
    const saved = await readSkillTreeClaim(restoring)
    if (saved && (await publishedSkillMatches(backup, before, saved.claim, true))) {
      return 'restoring'
    }
    return 'conflict'
  }
  if (
    (!before || (await matchingPath(before.path, before, beforeTree))) &&
    (!after || before?.path === after.path || !(await inspectPath(after.path)))
  ) {
    return 'ready'
  }
  return 'conflict'
}

function pendingConflict(action: SkillActionEvidence) {
  const paths = [...new Set([action.before?.path, action.after?.path].filter(Boolean))].join(', ')
  return new OperationError(
    'SKILL_SYNC_PENDING_CONFLICT',
    `An interrupted Skills sync could not verify ${paths}. Pending evidence and local files were preserved.`,
  )
}

async function clearPendingEvidence(
  pending: SkillSyncJournal,
  journal: string,
  assertRoot: AssertRoot,
) {
  const { action, beforeTree, stageTree } = pending
  const paths = pendingPaths(pending.stageId)
  const { stage, backup } = paths
  await assertRecord(skillSyncJournalName, journal)
  if (action.before && beforeTree && (await inspectPath(backup))) {
    clearSkillTree(backup, action.before, assertRoot, beforeTree)
  }
  if (action.after && stageTree && (await inspectPath(stage))) {
    clearSkillTree(stage, action.after, assertRoot, stageTree)
  }
  await clearSkillTreeClaim(paths.restoring, assertRoot)
  await clearRecord(paths.manifest, manifestText(pending.after), assertRoot)
  await clearRecord(paths.journal, journal, assertRoot)
  await clearRecord(skillSyncJournalName, journal, assertRoot)
  await syncDirectory('.')
}

async function cleanPending(pending: SkillSyncJournal, journal: string, assertRoot: AssertRoot) {
  if (!(await liveAfterMatches(pending.action))) {
    throw pendingConflict(pending.action)
  }
  await clearPendingEvidence(pending, journal, assertRoot)
}

async function cleanRestored(pending: SkillSyncJournal, journal: string, assertRoot: AssertRoot) {
  const { action, restored } = pending
  const { before, after } = action
  if (
    (before && !(await matchingPath(before.path, before, restored?.tree ?? null))) ||
    (after && after.path !== before?.path && (await inspectPath(after.path)))
  ) {
    throw pendingConflict(action)
  }
  await clearPendingEvidence(pending, journal, assertRoot)
}

async function discardPending(
  current: ManifestState,
  pending: SkillSyncJournal,
  journal: string,
  observed: 'ready' | 'retired' | 'restoring',
  assertRoot: AssertRoot,
) {
  const { before } = pending.action
  const paths = pendingPaths(pending.stageId)
  await assertRecord(skillSyncManifestName, current.text)
  await assertRecord(skillSyncJournalName, journal)
  let tree = before ? directoryIdentity(before.path) : null
  if (observed !== 'ready' && before) {
    assertTreeIdentity(paths.backup, pending.beforeTree)
    tree = await publishClaimedSkill(paths.backup, before, paths.restoring, assertRoot)
  }
  const restored = { tree }
  const rolledBack = { ...pending, restored }
  const text = `${JSON.stringify(rolledBack, null, 2)}\n`
  await clearRecord(paths.journal, journal, assertRoot)
  await publishRecord({
    path: skillSyncJournalName,
    text,
    previous: journal,
    staged: paths.rollback,
    assertRoot,
    async assertReady() {
      await assertRecord(skillSyncManifestName, current.text)
      const observed = await observeAction(pending)
      if (observed !== 'ready' && observed !== 'restoring') {
        throw pendingConflict(pending.action)
      }
      if (before && !(await matchingPath(before.path, before, tree))) {
        throw pendingConflict(pending.action)
      }
    },
  })
  await cleanRestored(rolledBack, text, assertRoot)
  return current
}

async function completePending(
  current: ManifestState,
  pending: SkillSyncJournal,
  journal: string,
  authority: PendingSkillAuthority,
  assertRoot: AssertRoot,
) {
  const text = manifestText(pending.after)
  if (current.text === text) {
    await cleanPending(pending, journal, assertRoot)
    return current
  }

  const beforeHash = current.text === undefined ? null : hashSyncBytes(current.text)
  if (pending.beforeHash !== beforeHash || !isDeepStrictEqual(current.manifest, pending.before)) {
    throw pendingConflict(pending.action)
  }
  if (pending.restored) {
    await cleanRestored(pending, journal, assertRoot)
    return current
  }

  const { action } = pending
  const paths = pendingPaths(pending.stageId)
  const { stage, backup } = paths
  const observed = await observeAction(pending)
  if (observed === 'conflict') {
    throw pendingConflict(action)
  }
  if (observed !== 'applied') {
    if (authority === 'superseded' || observed === 'restoring') {
      return discardPending(current, pending, journal, observed, assertRoot)
    }
    if (authority !== 'confirmed') {
      throw new OperationError(
        'SKILL_SYNC_PENDING',
        'Read a fresh, complete catalog confirming the interrupted Skills action and sync again.',
      )
    }
    await assertRecord(skillSyncManifestName, current.text)
    await assertRecord(skillSyncJournalName, journal)
    if (observed === 'ready' && action.before && changesSkillFiles(action)) {
      assertTreeIdentity(action.before.path, pending.beforeTree)
      if (
        action.after &&
        action.after.path !== action.before.path &&
        (await inspectPath(action.after.path))
      ) {
        throw changedSkillPath(action.after.path)
      }
      retireSkill(action.before, backup, assertRoot, pending.beforeTree ?? undefined)
    }
    if (action.after && changesSkillFiles(action)) {
      assertTreeIdentity(stage, pending.stageTree)
      await publishNewSkill(stage, action.after, assertRoot)
    }
  }

  await publishRecord({
    path: skillSyncManifestName,
    text,
    previous: current.text,
    staged: paths.manifest,
    assertRoot,
    async assertReady() {
      await assertRecord(skillSyncJournalName, journal)
      const observed = await observeAction(pending)
      if (observed !== 'applied' && (changesSkillFiles(action) || observed !== 'ready')) {
        throw pendingConflict(action)
      }
    },
  })
  await cleanPending(pending, journal, assertRoot)
  return { manifest: pending.after, text }
}

export async function recoverSkillSync(
  directory: string,
  current: ManifestState,
  authority: (pending: SkillSyncJournal | SkillSyncCycle) => PendingSkillAuthority,
  assertRoot: AssertRoot,
) {
  const journal = await readSkillSyncFile(skillSyncJournalName)
  if (journal === undefined) {
    return current
  }

  const [error, pending] = await tryCatch(() => {
    const raw: unknown = JSON.parse(journal)
    const single = skillSyncJournalSchema.safeParse(raw)
    return single.success ? single.data : skillSyncCycleSchema.parse(raw)
  })
  if (error) {
    throw new OperationError(
      'SKILL_SYNC_PENDING',
      'The pending Skills evidence is invalid or from an older CLI. Local files were preserved.',
    )
  }
  if (pending.after.directory !== directory) {
    throw new OperationError(
      'SKILL_SYNC_PENDING_CONFLICT',
      'The pending Skills evidence belongs to another destination.',
    )
  }
  if (pending.version === 3) {
    return recoverSkillCycle(
      directory,
      current,
      { pending, journal },
      () => {
        return authority(pending)
      },
      assertRoot,
    )
  }
  return completePending(current, pending, journal, authority(pending), assertRoot)
}

export async function publishSkillAction({
  directory,
  current,
  sources,
  withdrawals,
  action: { before, after, contents },
  assertRoot,
}: {
  directory: string
  current: ManifestState
  sources: SkillSyncManifest['sources']
  withdrawals: SkillWithdrawal[]
  action: SkillAction
  assertRoot: AssertRoot
}) {
  const stageId = randomUUID()
  const action = { before, after }
  const changesFiles = changesSkillFiles(action)
  const { stage, journal: stagedJournal } = pendingPaths(stageId)
  const beforeTree = before && changesFiles ? directoryIdentity(before.path) : null
  if (after && changesFiles) {
    if (!contents) {
      throw changedSkillPath(after.path)
    }
    stageSkill(stage, after, contents, assertRoot)
  }

  const next = skillManifest(
    directory,
    sources,
    withSkillAction(current.manifest?.installed ?? [], action),
    withdrawals,
  )
  const pending = skillSyncJournalSchema.parse({
    version: 2,
    stageId,
    before: current.manifest,
    beforeHash: current.text === undefined ? null : hashSyncBytes(current.text),
    after: next,
    action,
    beforeTree,
    stageTree: after && changesFiles ? directoryIdentity(stage) : null,
  })
  const journal = `${JSON.stringify(pending, null, 2)}\n`
  await publishRecord({
    path: skillSyncJournalName,
    text: journal,
    previous: undefined,
    staged: stagedJournal,
    assertRoot,
  })
  return completePending(current, pending, journal, 'confirmed', assertRoot)
}
