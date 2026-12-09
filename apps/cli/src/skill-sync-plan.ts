import { isDeepStrictEqual } from 'node:util'
import {
  type InstalledSkill,
  installedIdentity,
  type SkillActionEvidence,
  type SkillSourceAuthority,
  type SkillSourceEvidence,
  type SkillSyncJournal,
  type SkillSyncManifest,
  type SkillWithdrawal,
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

function authorityOf({ sourceKey, installationId, scopeId, workspaceId }: SkillSourceAuthority) {
  return { sourceKey, installationId, scopeId, workspaceId }
}

export function selectSkillSources(saved: SkillSourceEvidence[], selection: SourceSelection) {
  const selected = new Map(saved.map((source) => [source.sourceKey, source]))
  for (const key of selection.remove) {
    selected.delete(key)
  }

  const accepted: VerifiedSkillSource[] = []
  const unavailable: { sourceKey: string; reason: string }[] = []
  for (const source of selection.incoming) {
    const evidence = { ...source.binding, entries: source.entries.map((entry) => entry.evidence) }
    const previous = selected.get(evidence.sourceKey)
    const changedAuthority =
      previous && !isDeepStrictEqual(authorityOf(previous), authorityOf(evidence))
    if (changedAuthority && !selection.rebind.has(evidence.sourceKey)) {
      unavailable.push({
        sourceKey: evidence.sourceKey,
        reason:
          'Source is bound to another Client Authorization. Confirm a change with --rebind-source.',
      })
      continue
    }

    selected.set(evidence.sourceKey, evidence)
    accepted.push(source)
  }

  return {
    sources: [...selected.values()].sort((left, right) => {
      return left.sourceKey.localeCompare(right.sourceKey, 'en')
    }),
    accepted,
    remove: selection.remove,
    rebind: selection.rebind,
    unavailable,
  }
}

function catalogClaims(selected: ReturnType<typeof selectSkillSources>) {
  const retained = new Set<string>()
  type Candidate = VerifiedSkillSource['entries'][number] & { installationId: string }
  const fresh = new Map<string, Candidate[]>()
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
      candidates.push({ ...entry, installationId: source.binding.installationId })
      fresh.set(identity, candidates)
    }
  }

  return { retained, fresh, paths }
}

function withdrawalAuthorities(manifest: SkillSyncManifest | null) {
  const authorities = new Map<string, SkillSourceAuthority[]>()
  for (const { authorities: former, ...skill } of manifest?.withdrawals ?? []) {
    authorities.set(skillIdentity(skill), former)
  }
  for (const source of manifest?.sources ?? []) {
    for (const entry of source.entries) {
      const identity = installedIdentity(source.installationId, entry.skillId)
      const current = authorities.get(identity) ?? []
      authorities.set(identity, [...current, authorityOf(source)])
    }
  }
  return authorities
}

function orderSkillActions(actions: SkillAction[]) {
  const vacating = new Map<string, SkillAction>()
  for (const action of actions) {
    if (action.before && action.before.path !== action.after?.path) {
      vacating.set(action.before.path, action)
    }
  }

  const ready: SkillAction[] = []
  const waiting = new Map<SkillAction, SkillAction>()
  for (const action of actions) {
    const occupant = action.after && vacating.get(action.after.path)
    if (occupant) {
      waiting.set(occupant, action)
    } else {
      ready.push(action)
    }
  }
  for (const action of ready) {
    const successor = waiting.get(action)
    if (successor) {
      waiting.delete(action)
      ready.push(successor)
    }
  }

  // A cycle still has occupied destinations. The publisher leaves those copies in place.
  return [...ready, ...waiting.values()]
}

export function planSkillSync(
  before: SkillSyncManifest | null,
  selected: ReturnType<typeof selectSkillSources>,
) {
  const claims = catalogClaims(selected)
  const installed = new Map((before?.installed ?? []).map((skill) => [skillIdentity(skill), skill]))
  const currentAuthorities = selected.accepted.map(({ binding }) => authorityOf(binding))
  const former = withdrawalAuthorities(before)
  const actions: SkillAction[] = []
  const unchanged: InstalledSkill[] = []
  const conflicts: SkillConflict[] = []
  const withdrawals: SkillWithdrawal[] = []
  for (const [identity, skill] of installed) {
    const authorities = former.get(identity)
    if (claims.retained.has(identity) || !authorities) {
      continue
    }

    const { skillId, installationId } = skill
    withdrawals.push({ skillId, installationId, authorities })
    const confirmed = authorities.some((authority) => {
      return (
        selected.remove.has(authority.sourceKey) ||
        currentAuthorities.some((current) => {
          return (
            isDeepStrictEqual(current, authority) ||
            (current.sourceKey === authority.sourceKey && selected.rebind.has(current.sourceKey))
          )
        })
      )
    })
    if (confirmed) {
      actions.push({ before: skill, after: null })
    }
  }

  for (const [identity, candidates] of claims.fresh) {
    const [candidate] = candidates
    if (!candidate) {
      continue
    }

    const { installationId } = candidate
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

  return { actions: orderSkillActions(actions), unchanged, conflicts, withdrawals }
}

export function supportsPendingAction(pending: SkillSyncJournal, selection: SourceSelection) {
  const selected = selectSkillSources(pending.before?.sources ?? [], selection)
  const plan = planSkillSync(pending.before, selected)
  const proposed = plan.actions.some(({ before, after }) => {
    return isDeepStrictEqual({ before, after }, pending.action)
  })
  const { after } = pending.action
  if (!proposed || !after) {
    return proposed
  }

  const identity = skillIdentity(after)
  const original = pending.after.sources.filter(({ installationId, entries }) => {
    return entries.some(({ skillId }) => installedIdentity(installationId, skillId) === identity)
  })
  return selected.accepted.some(({ binding, entries }) => {
    const contributes = entries.some(({ evidence }) => {
      return installedIdentity(binding.installationId, evidence.skillId) === identity
    })
    return (
      contributes &&
      original.some((source) => {
        return (
          isDeepStrictEqual(authorityOf(source), authorityOf(binding)) ||
          (source.sourceKey === binding.sourceKey && selection.rebind.has(binding.sourceKey))
        )
      })
    )
  })
}
