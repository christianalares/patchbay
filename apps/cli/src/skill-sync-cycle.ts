import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { OperationError } from '@patchbay/utils'
import {
  hashSyncBytes,
  type InstalledSkill,
  type SkillDirectoryIdentity,
  type SkillSyncCycle,
  type SkillSyncManifest,
  type SkillWithdrawal,
  skillManifest,
  skillSyncCycleSchema,
  skillSyncJournalName,
  skillSyncManifestName,
  withSkillAction,
} from './skill-sync-evidence.js'
import { inspectPath, syncDirectory } from './skill-sync-files.js'
import type { PendingSkillAuthority, SkillAction } from './skill-sync-plan.js'
import {
  type AssertRoot,
  assertRecord,
  assertTreeIdentity,
  claimSkillDirectory,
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
  retireSkill,
  stageSkill,
} from './skill-sync-tree.js'

type MoveState = 'original' | 'vacant' | 'publishing' | 'published' | 'restoring'
type CycleEvidence = { pending: SkillSyncCycle; journal: string }

function movePaths(stageId: string, index: number) {
  const suffix = `${stageId}-${index}`
  return {
    stage: `.patchbay-skills-stage-${suffix}`,
    backup: `.patchbay-skills-retired-${suffix}`,
    publishing: `.patchbay-skills-claim-${suffix}`,
    restoring: `.patchbay-skills-restore-${suffix}`,
  }
}

function journalStage(pending: SkillSyncCycle, phase = pending.phase.state) {
  return `.patchbay-skills-cycle-${pending.stageId}-${phase}`
}

function manifestStage(pending: SkillSyncCycle) {
  return `.patchbay-skills-manifest-${pending.stageId}`
}

function cycleConflict(pending: SkillSyncCycle) {
  const paths = pending.moves.map(({ before }) => before.path).join(', ')
  return new OperationError(
    'SKILL_SYNC_PENDING_CONFLICT',
    `An interrupted Skills rename cycle could not verify ${paths}. Pending evidence and local files were preserved.`,
  )
}

async function checkedTree(path: string, skill: InstalledSkill, identity: SkillDirectoryIdentity) {
  return isDeepStrictEqual(directoryIdentity(path), identity) && installedFilesMatch(skill, path)
}

async function observeCycle(pending: SkillSyncCycle) {
  const retired: boolean[] = []
  for (const [index, { before, after, beforeTree, stageTree }] of pending.moves.entries()) {
    const { stage, backup } = movePaths(pending.stageId, index)
    if (!(await checkedTree(stage, after, stageTree))) {
      throw cycleConflict(pending)
    }
    const backedUp = !!(await inspectPath(backup))
    if (!(await checkedTree(backedUp ? backup : before.path, before, beforeTree))) {
      throw cycleConflict(pending)
    }
    retired.push(backedUp)
  }

  const states: MoveState[] = []
  for (const [index, { after }] of pending.moves.entries()) {
    // Each move's final destination is the previous move's original path.
    const occupantIndex = (index + pending.moves.length - 1) % pending.moves.length
    const occupant = pending.moves[occupantIndex]?.before
    const paths = movePaths(pending.stageId, index)
    const oldPaths = movePaths(pending.stageId, occupantIndex)
    if (!occupant) {
      throw cycleConflict(pending)
    }
    if (!retired[occupantIndex]) {
      states.push('original')
      continue
    }
    if (!(await inspectPath(after.path))) {
      states.push('vacant')
      continue
    }

    const publishing = await readSkillTreeClaim(paths.publishing)
    const restoring = await readSkillTreeClaim(oldPaths.restoring)
    if (publishing && (await publishedSkillMatches(paths.stage, after, publishing.claim, true))) {
      const complete = await publishedSkillMatches(paths.stage, after, publishing.claim)
      states.push(complete ? 'published' : 'publishing')
    } else if (
      pending.phase.state === 'rollback' &&
      restoring &&
      (await publishedSkillMatches(oldPaths.backup, occupant, restoring.claim, true))
    ) {
      states.push('restoring')
    } else {
      throw cycleConflict(pending)
    }
  }

  if (
    states.some((state) => state === 'published' || state === 'publishing') &&
    !retired.every(Boolean)
  ) {
    throw cycleConflict(pending)
  }
  return { retired, states }
}

async function changePhase(
  { pending, journal }: CycleEvidence,
  phase: SkillSyncCycle['phase'],
  assertRoot: AssertRoot,
): Promise<CycleEvidence> {
  const next = { ...pending, phase }
  const text = `${JSON.stringify(next, null, 2)}\n`
  await clearRecord(journalStage(pending), journal, assertRoot)
  await publishRecord({
    path: skillSyncJournalName,
    text,
    previous: journal,
    staged: journalStage(next),
    assertRoot,
  })
  return { pending: next, journal: text }
}

async function cleanCycle({ pending, journal }: CycleEvidence, assertRoot: AssertRoot) {
  await assertRecord(skillSyncJournalName, journal)
  for (const [index, move] of pending.moves.entries()) {
    const { stage, backup, publishing, restoring } = movePaths(pending.stageId, index)
    clearSkillTree(stage, move.after, assertRoot, move.stageTree)
    if (pending.phase.state === 'staging' && (await inspectPath(backup))) {
      throw cycleConflict(pending)
    }
    clearSkillTree(backup, move.before, assertRoot, move.beforeTree)
    for (const record of [publishing, restoring]) {
      await clearSkillTreeClaim(record, assertRoot)
    }
  }

  if (pending.phase.state === 'staging') {
    const next = { ...pending, phase: { state: 'publishing' } }
    await clearRecord(
      journalStage(pending, 'publishing'),
      `${JSON.stringify(next, null, 2)}\n`,
      assertRoot,
    )
  }
  await clearRecord(manifestStage(pending), manifestText(pending.after), assertRoot)
  await clearRecord(journalStage(pending), journal, assertRoot)
  await clearRecord(skillSyncJournalName, journal, assertRoot)
  await syncDirectory('.')
}

async function rollbackCycle(evidence: CycleEvidence, assertRoot: AssertRoot) {
  const { pending } = evidence
  const { retired, states } = await observeCycle(pending)
  for (const [index, { after }] of pending.moves.entries()) {
    if (states[index] !== 'published' && states[index] !== 'publishing') {
      continue
    }
    const { publishing, stage } = movePaths(pending.stageId, index)
    const claim = await readSkillTreeClaim(publishing)
    if (!claim || !(await publishedSkillMatches(stage, after, claim.claim, true))) {
      throw cycleConflict(pending)
    }
    clearSkillTree(after.path, after, assertRoot, claim.claim, stage)
  }

  const trees: SkillDirectoryIdentity[] = []
  for (const [index, { before, beforeTree }] of pending.moves.entries()) {
    const { backup, restoring } = movePaths(pending.stageId, index)
    let tree = beforeTree
    if (retired[index]) {
      assertTreeIdentity(backup, beforeTree)
      tree = await publishClaimedSkill(backup, before, restoring, assertRoot)
    }
    if (!(await checkedTree(before.path, before, tree))) {
      throw cycleConflict(pending)
    }
    trees.push(tree)
  }
  const restored = await changePhase(evidence, { state: 'restored', trees }, assertRoot)
  await cleanCycle(restored, assertRoot)
}

export async function recoverSkillCycle(
  directory: string,
  current: ManifestState,
  evidence: CycleEvidence,
  authority: () => PendingSkillAuthority,
  assertRoot: AssertRoot,
) {
  const { pending, journal } = evidence
  const text = manifestText(pending.after)
  if (directory !== pending.before.directory) {
    throw cycleConflict(pending)
  }
  if (current.text === text) {
    for (const { after } of pending.moves) {
      if (!(await installedFilesMatch(after))) {
        throw cycleConflict(pending)
      }
    }
    await cleanCycle(evidence, assertRoot)
    return current
  }
  if (
    !current.text ||
    pending.beforeHash !== hashSyncBytes(current.text) ||
    !isDeepStrictEqual(current.manifest, pending.before)
  ) {
    throw cycleConflict(pending)
  }

  await assertRecord(skillSyncManifestName, current.text)
  await assertRecord(skillSyncJournalName, journal)
  if (pending.phase.state === 'staging' || pending.phase.state === 'restored') {
    const trees = pending.phase.state === 'restored' ? pending.phase.trees : null
    for (const [index, { before, beforeTree }] of pending.moves.entries()) {
      const tree = trees ? trees[index] : beforeTree
      if (!tree || !(await checkedTree(before.path, before, tree))) {
        throw cycleConflict(pending)
      }
    }
    await cleanCycle(evidence, assertRoot)
    return current
  }
  if (pending.phase.state === 'rollback') {
    await rollbackCycle(evidence, assertRoot)
    return current
  }

  const { retired, states } = await observeCycle(pending)
  if (!states.every((state) => state === 'published')) {
    const answer = authority()
    if (answer === 'superseded') {
      const rollback = await changePhase(evidence, { state: 'rollback' }, assertRoot)
      await rollbackCycle(rollback, assertRoot)
      return current
    }
    if (answer !== 'confirmed') {
      throw new OperationError(
        'SKILL_SYNC_PENDING',
        'Read a fresh, complete catalog confirming the interrupted Skills rename cycle and sync again.',
      )
    }

    for (const [index, { before, beforeTree }] of pending.moves.entries()) {
      if (!retired[index]) {
        const { backup } = movePaths(pending.stageId, index)
        retireSkill(before, backup, assertRoot, beforeTree)
      }
    }
    for (const [index, { after, stageTree }] of pending.moves.entries()) {
      if (states[index] !== 'published') {
        const { stage, publishing } = movePaths(pending.stageId, index)
        assertTreeIdentity(stage, stageTree)
        await publishClaimedSkill(stage, after, publishing, assertRoot)
      }
    }
  }

  await publishRecord({
    path: skillSyncManifestName,
    text,
    previous: current.text,
    staged: manifestStage(pending),
    assertRoot,
    async assertReady() {
      await assertRecord(skillSyncJournalName, journal)
      const { states } = await observeCycle(pending)
      if (!states.every((state) => state === 'published')) {
        throw cycleConflict(pending)
      }
    },
  })
  await cleanCycle(evidence, assertRoot)
  return { manifest: pending.after, text }
}

export async function publishSkillCycle({
  directory,
  current,
  sources,
  withdrawals,
  actions,
  assertRoot,
}: {
  directory: string
  current: ManifestState
  sources: SkillSyncManifest['sources']
  withdrawals: SkillWithdrawal[]
  actions: SkillAction[]
  assertRoot: AssertRoot
}) {
  if (!current.manifest || !current.text) {
    throw new OperationError(
      'SKILL_SYNC_PENDING_CONFLICT',
      'The Skills rename cycle has no ownership record.',
    )
  }

  const stageId = randomUUID()
  const moves = actions.map(({ before, after }, index) => {
    const { stage } = movePaths(stageId, index)
    return {
      before,
      after,
      beforeTree: before && directoryIdentity(before.path),
      stageTree: claimSkillDirectory(stage, 0o700, assertRoot),
    }
  })
  const after = skillManifest(
    directory,
    sources,
    moves.reduce(withSkillAction, current.manifest.installed),
    withdrawals,
  )
  const pending = skillSyncCycleSchema.parse({
    version: 3,
    stageId,
    before: current.manifest,
    beforeHash: hashSyncBytes(current.text),
    after,
    moves,
    phase: { state: 'staging' },
  })
  const journal = `${JSON.stringify(pending, null, 2)}\n`
  await publishRecord({
    path: skillSyncJournalName,
    text: journal,
    previous: undefined,
    staged: journalStage(pending),
    assertRoot,
  })
  for (const [index, move] of pending.moves.entries()) {
    const contents = actions[index]?.contents
    if (!contents) {
      throw changedSkillPath(move.after.path)
    }

    const { stage } = movePaths(stageId, index)
    stageSkill(stage, move.after, contents, assertRoot, move.stageTree)
  }

  const ready = await changePhase({ pending, journal }, { state: 'publishing' }, assertRoot)
  return recoverSkillCycle(directory, current, ready, () => 'confirmed', assertRoot)
}
