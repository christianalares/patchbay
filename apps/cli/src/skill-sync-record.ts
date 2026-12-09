import { linkSync, lstatSync, mkdirSync, renameSync, type Stats, unlinkSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { OperationError } from '@patchbay/utils'
import {
  type InstalledSkill,
  type SkillDirectoryIdentity,
  type SkillSyncManifest,
  skillDirectoryIdentitySchema,
} from './skill-sync-evidence.js'
import {
  inspectPath,
  readSkillSyncFile,
  syncDirectory,
  writeStagedFile,
} from './skill-sync-files.js'
import { changedSkillPath, publishNewSkill } from './skill-sync-tree.js'

export type AssertRoot = () => void
export type ManifestState = { manifest: SkillSyncManifest | null; text: string | undefined }

export function manifestText(manifest: SkillSyncManifest) {
  return `${JSON.stringify(manifest, null, 2)}\n`
}

export function directoryIdentity(path: string) {
  const info = lstatSync(path, { throwIfNoEntry: false })
  return info?.isDirectory() ? { device: info.dev, inode: info.ino } : null
}

export function assertTreeIdentity(path: string, expected: SkillDirectoryIdentity | null) {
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

export async function assertRecord(path: string, expected: string | undefined) {
  const observed = lstatSync(path, { throwIfNoEntry: false })
  const current = await readSkillSyncFile(path)
  if (current !== expected) {
    throw ownershipRecordsChanged()
  }
  assertRecordIdentity(path, observed)
  return observed
}

export async function clearRecord(path: string, expected: string, assertRoot: AssertRoot) {
  assertRoot()
  if (await inspectPath(path)) {
    const observed = await assertRecord(path, expected)
    assertRoot()
    assertRecordIdentity(path, observed)
    unlinkSync(path)
  }
}

export async function publishRecord({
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

export async function readSkillTreeClaim(path: string) {
  // The staged record can survive a stop before it is linked under its final name.
  const text = await readSkillSyncFile(path)
  const staged = await readSkillSyncFile(`${path}.tmp`)
  if (text !== undefined && staged !== undefined && text !== staged) {
    throw changedSkillPath(path)
  }

  const evidence = text ?? staged
  if (evidence === undefined) {
    return undefined
  }

  const claim = skillDirectoryIdentitySchema.parse(JSON.parse(evidence))
  return { claim, evidence }
}

export function claimSkillDirectory(path: string, mode: number, assertRoot: AssertRoot) {
  assertRoot()
  mkdirSync(path, { mode })
  const identity = directoryIdentity(path)
  if (!identity) {
    throw changedSkillPath(path)
  }
  return identity
}

export async function publishClaimedSkill(
  source: string,
  skill: InstalledSkill,
  record: string,
  assertRoot: AssertRoot,
) {
  const saved = await readSkillTreeClaim(record)
  let claim = saved?.claim
  if (!(await inspectPath(skill.path))) {
    // A previous rollback may have removed a claimed directory before cleaning its record.
    if (saved) {
      throw changedSkillPath(skill.path)
    }
    claim = claimSkillDirectory(skill.path, 0o755, assertRoot)
    await publishRecord({
      path: record,
      text: JSON.stringify(claim),
      previous: undefined,
      staged: `${record}.tmp`,
      assertRoot,
    })
  }
  if (!claim) {
    throw changedSkillPath(skill.path)
  }

  await publishNewSkill(source, skill, assertRoot, claim)
  return claim
}

export async function clearSkillTreeClaim(path: string, assertRoot: AssertRoot) {
  const claimed = await readSkillTreeClaim(path)
  if (claimed) {
    await clearRecord(`${path}.tmp`, claimed.evidence, assertRoot)
    await clearRecord(path, claimed.evidence, assertRoot)
  }
}
