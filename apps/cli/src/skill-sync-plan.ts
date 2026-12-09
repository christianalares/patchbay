import { isDeepStrictEqual } from 'node:util'
import {
  type InstalledSkill,
  installedIdentity,
  type SkillActionEvidence,
  type SkillSourceEvidence,
  type SkillSyncManifest,
  skillIdentity,
} from './skill-sync-evidence.js'
import type { VerifiedSkillSource } from './skill-sync-input.js'

export type SkillAction = SkillActionEvidence & { contents?: Map<string, Buffer> }
export type SkillConflict = { skillId: string; path: string | null; reason: string }

export type SourceSelection = {
  incoming: VerifiedSkillSource[]
  remove: Set<string>
  rebind: Set<string>
}

export function selectSkillSources(saved: SkillSourceEvidence[], selection: SourceSelection) {
  const selected = new Map(saved.map((source) => [source.sourceKey, source]))
  const removed = new Set<string>()
  for (const key of selection.remove) {
    const source = selected.get(key)
    if (source) {
      removed.add(source.installationId)
      selected.delete(key)
    }
  }

  const accepted: VerifiedSkillSource[] = []
  const unavailable: { sourceKey: string; reason: string }[] = []
  for (const source of selection.incoming) {
    const evidence = { ...source.binding, entries: source.entries.map((entry) => entry.evidence) }
    const previous = selected.get(evidence.sourceKey)
    const changedAuthority =
      previous &&
      (previous.installationId !== evidence.installationId ||
        previous.scopeId !== evidence.scopeId ||
        previous.workspaceId !== evidence.workspaceId)
    if (changedAuthority && !selection.rebind.has(evidence.sourceKey)) {
      unavailable.push({
        sourceKey: evidence.sourceKey,
        reason:
          'Source is bound to another Client Authorization. Confirm a change with --rebind-source.',
      })
      continue
    }

    if (changedAuthority) {
      removed.add(previous.installationId)
    }
    selected.set(evidence.sourceKey, evidence)
    accepted.push(source)
  }

  return {
    sources: [...selected.values()].sort((left, right) =>
      left.sourceKey.localeCompare(right.sourceKey, 'en'),
    ),
    accepted,
    removed,
    unavailable,
  }
}

function catalogClaims(selected: ReturnType<typeof selectSkillSources>) {
  const retained = new Set<string>()
  const fresh = new Map<string, VerifiedSkillSource['entries']>()
  const paths = new Map<string, Set<string>>()
  for (const { installationId, entries } of selected.sources) {
    for (const entry of entries) {
      const identity = installedIdentity(installationId, entry.skillId)
      retained.add(identity)
      if (entry.path) {
        const owners = paths.get(entry.path) ?? new Set()
        owners.add(identity)
        paths.set(entry.path, owners)
      }
    }
  }

  for (const source of selected.accepted) {
    for (const entry of source.entries) {
      const identity = installedIdentity(source.binding.installationId, entry.evidence.skillId)
      const candidates = fresh.get(identity) ?? []
      candidates.push(entry)
      fresh.set(identity, candidates)
    }
  }

  return { retained, fresh, paths }
}

export function planSkillSync(
  before: SkillSyncManifest | null,
  selected: ReturnType<typeof selectSkillSources>,
) {
  const claims = catalogClaims(selected)
  const installed = new Map((before?.installed ?? []).map((skill) => [skillIdentity(skill), skill]))
  const authoritativeInstallations = new Set([
    ...selected.removed,
    ...selected.accepted.map(({ binding }) => binding.installationId),
  ])
  const actions: SkillAction[] = []
  const unchanged: InstalledSkill[] = []
  const conflicts: SkillConflict[] = []
  for (const [identity, skill] of installed) {
    if (!claims.retained.has(identity) && authoritativeInstallations.has(skill.installationId)) {
      actions.push({ before: skill, after: null })
    }
  }

  for (const [identity, candidates] of claims.fresh) {
    const [candidate] = candidates
    const installationId = identity.split(':')[0]
    if (!candidate || !installationId) {
      continue
    }

    const { skillId, path, revision, files } = candidate.evidence
    const previous = installed.get(identity)
    let reason: string | undefined
    if (candidates.some(({ evidence }) => !isDeepStrictEqual(evidence, candidate.evidence))) {
      reason = 'Configured sources disagree about this skill.'
    } else if (!path) {
      reason = 'Choose a shorter prefix or a portable authored name.'
    } else if ((claims.paths.get(path)?.size ?? 0) > 1) {
      reason = 'More than one skill claims this local path.'
    } else if (previous && revision < previous.revision) {
      reason = 'Read a fresh catalog for the installed skill revision.'
    }
    if (reason || !path) {
      conflicts.push({ skillId, path, reason: reason ?? 'The installed name is invalid.' })
      continue
    }

    const after = { installationId, skillId, path, files, revision }
    if (previous && isDeepStrictEqual(previous, after)) {
      unchanged.push(previous)
    } else {
      actions.push({ before: previous ?? null, after, contents: candidate.contents })
    }
  }

  // Retire old names before evaluating new installs that can use those paths.
  actions.sort((left, right) => Number(right.before !== null) - Number(left.before !== null))
  return { actions, unchanged, conflicts }
}
