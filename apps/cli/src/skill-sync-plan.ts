import {
  type InstalledSkill,
  installedIdentity,
  type SkillContribution,
  type SkillSourceEvidence,
  type SkillSyncManifest,
  skillSyncManifestSchema,
} from './skill-sync-evidence.js'
import { inspectPath, installedFilesMatch, type SkillInstallation } from './skill-sync-files.js'
import type { VerifiedSkillSource } from './skill-sync-input.js'

type Candidate = SkillContribution & { installationId: string }
type Conflict = { skillId: string; path: string | null; reason: string }

function sourceBinding(source: SkillSourceEvidence) {
  return JSON.stringify([source.installationId, source.scopeId, source.workspaceId])
}

function mergeSources(saved: SkillSourceEvidence[], incoming: VerifiedSkillSource[]) {
  const selected = new Map(saved.map((source) => [source.sourceKey, source]))
  const accepted: VerifiedSkillSource[] = []
  const unavailable: { sourceKey: string; reason: string }[] = []
  for (const source of incoming) {
    const { evidence } = source
    const previous = selected.get(evidence.sourceKey)
    if (previous && sourceBinding(previous) !== sourceBinding(evidence)) {
      unavailable.push({
        sourceKey: evidence.sourceKey,
        reason: 'Source is bound to another Client Authorization.',
      })
      continue
    }
    selected.set(evidence.sourceKey, evidence)
    accepted.push(source)
  }
  return { selected: [...selected.values()], accepted, unavailable }
}

function catalogClaims(sources: SkillSourceEvidence[]) {
  const evidenceByIdentity = new Map<string, Set<string>>()
  const identitiesByPath = new Map<string, Set<string>>()
  for (const { installationId, entries } of sources) {
    for (const entry of entries) {
      const identity = installedIdentity(installationId, entry.skillId)
      const evidence = evidenceByIdentity.get(identity) ?? new Set()
      evidence.add(JSON.stringify(entry))
      evidenceByIdentity.set(identity, evidence)
      if (entry.path) {
        const owners = identitiesByPath.get(entry.path) ?? new Set()
        owners.add(identity)
        identitiesByPath.set(entry.path, owners)
      }
    }
  }

  return { evidenceByIdentity, identitiesByPath }
}

async function evaluateCandidate(
  candidate: Candidate,
  previous: InstalledSkill | undefined,
  claims: ReturnType<typeof catalogClaims>,
) {
  const { installationId, skillId, path, files, revision } = candidate
  const identity = installedIdentity(installationId, skillId)
  if ((claims.evidenceByIdentity.get(identity)?.size ?? 0) > 1) {
    return { reason: 'Configured sources disagree about this skill.' }
  }
  if (!path) {
    return { reason: 'Choose a shorter prefix or a portable authored name.' }
  }
  if ((claims.identitiesByPath.get(path)?.size ?? 0) > 1) {
    return { reason: 'More than one skill claims this local path.' }
  }

  if (previous) {
    if (!(await installedFilesMatch(previous))) {
      return { reason: 'The managed skill has local changes or is missing.' }
    }
    if (
      previous.path !== path ||
      previous.revision !== revision ||
      JSON.stringify(previous.files) !== JSON.stringify(files)
    ) {
      return { reason: 'The managed skill needs reconciliation.' }
    }
    return { unchanged: previous }
  }
  if (await inspectPath(path)) {
    return { reason: 'The local path is occupied.' }
  }

  return { install: { installationId, skillId, path, files, revision } }
}

export async function planInitialSkillSync(
  directory: string,
  before: SkillSyncManifest | null,
  incoming: VerifiedSkillSource[],
) {
  const sources = mergeSources(before?.sources ?? [], incoming)
  const claims = catalogClaims(sources.selected)
  const installed = new Map(
    (before?.installed ?? []).map((skill) => [
      installedIdentity(skill.installationId, skill.skillId),
      skill,
    ]),
  )
  const seen = new Set<string>()
  const installs: SkillInstallation[] = []
  const unchanged: InstalledSkill[] = []
  const conflicts: Conflict[] = []
  for (const source of sources.accepted) {
    const { installationId, entries } = source.evidence
    for (const entry of entries) {
      const identity = installedIdentity(installationId, entry.skillId)
      const contents = source.contents.get(entry.skillId)
      if (seen.has(identity) || !contents) {
        continue
      }
      seen.add(identity)

      const candidate = await evaluateCandidate(
        { ...entry, installationId },
        installed.get(identity),
        claims,
      )
      if (candidate.reason) {
        conflicts.push({ skillId: entry.skillId, path: entry.path, reason: candidate.reason })
      } else if (candidate.unchanged) {
        unchanged.push(candidate.unchanged)
      } else if (candidate.install) {
        installed.set(identity, candidate.install)
        installs.push({ evidence: candidate.install, contents })
      }
    }
  }

  const after = skillSyncManifestSchema.parse({
    version: 1,
    directory,
    sources: sources.selected.sort((left, right) => left.sourceKey.localeCompare(right.sourceKey)),
    installed: [...installed.values()],
  })
  return {
    after,
    installs,
    unchanged,
    conflicts,
    unavailable: sources.unavailable,
    accepted: sources.accepted.length,
  }
}
