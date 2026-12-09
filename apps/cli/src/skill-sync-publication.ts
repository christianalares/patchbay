import { randomUUID } from 'node:crypto'
import { linkSync, lstatSync, renameSync, type Stats, unlinkSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { OperationError, tryCatch } from '@patchbay/utils'
import {
  changesSkillFiles,
  hashSyncBytes,
  type SkillActionEvidence,
  type SkillDirectoryIdentity,
  type SkillSyncJournal,
  type SkillSyncManifest,
  type SkillWithdrawal,
  skillManifest,
  skillSyncJournalName,
  skillSyncJournalSchema,
  skillSyncManifestName,
  withSkillAction,
} from './skill-sync-evidence.js'
import {
  inspectPath,
  readSkillSyncFile,
  syncDirectory,
  writeStagedFile,
} from './skill-sync-files.js'
import type { SkillAction } from './skill-sync-plan.js'
import {
  changedSkillPath,
  clearSkillTree,
  installedFilesMatch,
  publishedSkillMatches,
  publishNewSkill,
  retireSkill,
  stageSkill,
} from './skill-sync-tree.js'

type AssertRoot = () => void
type ManifestState = { manifest: SkillSyncManifest | null; text: string | undefined }

function manifestText(manifest: SkillSyncManifest) {
  return `${JSON.stringify(manifest, null, 2)}\n`
}

function pendingPaths(stageId: string) {
  return {
    stage: `.patchbay-skills-stage-${stageId}`,
    backup: `.patchbay-skills-retired-${stageId}`,
    manifest: `.patchbay-skills-manifest-${stageId}`,
    journal: `.patchbay-skills-journal-${stageId}`,
  }
}

function directoryIdentity(path: string) {
  const info = lstatSync(path, { throwIfNoEntry: false })
  return info?.isDirectory() ? { device: info.dev, inode: info.ino } : null
}

function assertTreeIdentity(path: string, expected: SkillDirectoryIdentity | null) {
  if (!expected || !isDeepStrictEqual(directoryIdentity(path), expected)) {
    throw changedSkillPath(path)
  }
}

function ownershipRecordsChanged() {
  return new OperationError(
    'SKILL_SYNC_MANIFEST_CHANGED',
    'The Skills ownership records changed during sync.',
  )
}

function assertRecordIdentity(path: string, before: Stats | undefined) {
  const after = lstatSync(path, { throwIfNoEntry: false })
  if (before === undefined && after === undefined) {
    return
  }
  if (
    !before?.isFile() ||
    !after?.isFile() ||
    before.dev !== after.dev ||
    before.ino !== after.ino ||
    before.size !== after.size ||
    before.ctimeMs !== after.ctimeMs ||
    before.mtimeMs !== after.mtimeMs
  ) {
    throw ownershipRecordsChanged()
  }
}

async function assertRecord(path: string, expected: string | undefined) {
  const observed = lstatSync(path, { throwIfNoEntry: false })
  const current = await readSkillSyncFile(path)
  if (current !== expected) {
    throw ownershipRecordsChanged()
  }
  assertRecordIdentity(path, observed)
  return observed
}

async function clearRecord(path: string, expected: string, assertRoot: AssertRoot) {
  assertRoot()
  if (await inspectPath(path)) {
    const observed = await assertRecord(path, expected)
    assertRoot()
    assertRecordIdentity(path, observed)
    unlinkSync(path)
  }
}

async function publishRecord({
  path,
  text,
  previous,
  staged,
  assertRoot,
  assertReady,
}: {
  path: string
  text: string
  previous: string | undefined
  staged: string
  assertRoot: AssertRoot
  assertReady?: () => Promise<void>
}) {
  assertRoot()
  if (!(await inspectPath(staged))) {
    await writeStagedFile(staged, text, 0o600)
  }
  try {
    const stagedRecord = await assertRecord(staged, text)
    const priorRecord = await assertRecord(path, previous)
    await assertReady?.()
    assertRoot()
    assertRecordIdentity(staged, stagedRecord)
    assertRecordIdentity(path, priorRecord)
    if (previous === undefined) {
      linkSync(staged, path)
    } else {
      renameSync(staged, path)
    }
    await syncDirectory('.')
  } finally {
    await clearRecord(staged, text, assertRoot)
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
  const { stage, backup } = pendingPaths(pending.stageId)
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
    return after && !(await inspectPath(before.path)) && !(await inspectPath(after.path))
      ? 'retired'
      : 'conflict'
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

async function cleanPending(pending: SkillSyncJournal, journal: string, assertRoot: AssertRoot) {
  const { action, beforeTree, stageTree } = pending
  const paths = pendingPaths(pending.stageId)
  const { stage, backup } = paths
  if (!(await liveAfterMatches(action))) {
    throw pendingConflict(action)
  }

  await assertRecord(skillSyncJournalName, journal)
  if (action.before && beforeTree && (await inspectPath(backup))) {
    assertTreeIdentity(backup, beforeTree)
    clearSkillTree(backup, action.before, assertRoot)
  }
  if (action.after && stageTree && (await inspectPath(stage))) {
    assertTreeIdentity(stage, stageTree)
    clearSkillTree(stage, action.after, assertRoot)
  }
  await clearRecord(paths.manifest, manifestText(pending.after), assertRoot)
  await clearRecord(paths.journal, journal, assertRoot)
  await clearRecord(skillSyncJournalName, journal, assertRoot)
  await syncDirectory('.')
}

async function completePending(
  current: ManifestState,
  pending: SkillSyncJournal,
  journal: string,
  authorized: boolean,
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

  const { action } = pending
  const paths = pendingPaths(pending.stageId)
  const { stage, backup } = paths
  const observed = await observeAction(pending)
  if (observed === 'conflict') {
    throw pendingConflict(action)
  }
  if (observed !== 'applied') {
    if (!authorized) {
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
      retireSkill(action.before, backup, assertRoot)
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
  authorized: (pending: SkillSyncJournal) => boolean,
  assertRoot: AssertRoot,
) {
  const journal = await readSkillSyncFile(skillSyncJournalName)
  if (journal === undefined) {
    return current
  }

  const [error, pending] = await tryCatch(() => {
    const raw: unknown = JSON.parse(journal)
    return skillSyncJournalSchema.parse(raw)
  })
  if (error) {
    throw new OperationError(
      'SKILL_SYNC_PENDING',
      'The pending Skills evidence is invalid or from an older CLI. Local files were preserved.',
    )
  }
  if (pending.after.directory !== directory) {
    throw pendingConflict(pending.action)
  }
  return completePending(current, pending, journal, authorized(pending), assertRoot)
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
  return completePending(current, pending, journal, true, assertRoot)
}
