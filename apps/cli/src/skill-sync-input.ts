import { createHash } from 'node:crypto'
import { skillGetOutputSchema, skillListOutputSchema } from '@patchbay/contracts'
import { prepareLocalSkillBundle } from '@patchbay/services'
import { OperationError, tryCatch } from '@patchbay/utils'
import { z } from 'zod'
import {
  type SkillContribution,
  type SkillSourceEvidence,
  skillSyncSourceKey,
} from './skill-sync-evidence.js'

const availableSource = z.strictObject({
  sourceKey: skillSyncSourceKey,
  pages: z.array(z.unknown()),
  bundles: z.array(z.unknown()),
})
const inputSchema = z.strictObject({
  version: z.literal(1),
  sources: z.array(
    z.union([
      availableSource,
      z.strictObject({ sourceKey: skillSyncSourceKey, unavailable: z.literal(true) }),
    ]),
  ),
})
const pageSchema = z.strictObject({
  requestCursor: z.string().min(1).nullable(),
  result: skillListOutputSchema.extend({
    entries: skillListOutputSchema.shape.entries.max(50),
    status: z.literal('enabled'),
    scopeId: z.string().min(1),
    nextCursor: z.string().min(1).optional(),
  }),
})

function badCatalog() {
  return new OperationError(
    'SKILL_SYNC_CATALOG_INVALID',
    'Read a fresh, complete Enabled catalog and its pinned bundles.',
  )
}

type ParsedPage = z.infer<typeof pageSchema>['result']

function catalogBinding(page: ParsedPage) {
  const { version, installationId, scopeId, workspaceId, status, localSyncPrefix } = page
  return JSON.stringify([version, installationId, scopeId, workspaceId, status, localSyncPrefix])
}

function completeCatalog(rawPages: unknown[]) {
  const pages = pageSchema.array().parse(rawPages)
  const first = pages[0]?.result
  if (!first) {
    throw badCatalog()
  }

  const cursors = new Set<string>()
  const skills = new Set<string>()
  const binding = catalogBinding(first)
  let expectedCursor: string | null = null
  for (const [index, { requestCursor, result }] of pages.entries()) {
    const last = index === pages.length - 1
    if (
      requestCursor !== expectedCursor ||
      catalogBinding(result) !== binding ||
      result.complete !== last ||
      (last
        ? result.nextCursor !== undefined
        : !result.nextCursor || cursors.has(result.nextCursor))
    ) {
      throw badCatalog()
    }
    if (result.nextCursor) {
      cursors.add(result.nextCursor)
      expectedCursor = result.nextCursor
    }
    for (const entry of result.entries) {
      const id = entry.skillId.toLowerCase()
      if (!entry.enabled || entry.workspaceId !== first.workspaceId || skills.has(id)) {
        throw badCatalog()
      }
      skills.add(id)
    }
  }

  return { first, entries: pages.flatMap(({ result }) => result.entries) }
}

async function pinnedSource({ sourceKey, pages, bundles }: z.infer<typeof availableSource>) {
  const { first, entries } = completeCatalog(pages)
  const { installationId, scopeId, workspaceId, localSyncPrefix } = first
  const checkedBundles = skillGetOutputSchema.array().parse(bundles)
  const bySkill = new Map(checkedBundles.map((bundle) => [bundle.skillId, bundle]))
  if (checkedBundles.length !== entries.length || bySkill.size !== entries.length) {
    throw badCatalog()
  }

  const entriesWithContents: { evidence: SkillContribution; contents: Map<string, Buffer> }[] = []
  for (const entry of entries) {
    const bundle = bySkill.get(entry.skillId)
    if (
      !bundle ||
      bundle.installationId !== installationId ||
      bundle.scopeId !== scopeId ||
      bundle.workspaceId !== workspaceId ||
      bundle.revision !== entry.revision ||
      bundle.name !== entry.name ||
      bundle.description !== entry.description ||
      bundle.enabled !== entry.enabled ||
      bundle.dashboardUrl !== entry.dashboardUrl
    ) {
      throw badCatalog()
    }

    const prepared = await prepareLocalSkillBundle(bundle.files, localSyncPrefix)
    if (prepared.name !== entry.name || prepared.description !== entry.description) {
      throw badCatalog()
    }

    const files = prepared.files.sort((left, right) => left.path.localeCompare(right.path, 'en'))
    const contents = new Map(files.map((file) => [file.path, Buffer.from(file.content, 'base64')]))
    entriesWithContents.push({
      evidence: {
        skillId: entry.skillId,
        name: entry.name,
        revision: entry.revision,
        path: prepared.installedName,
        files: Array.from(contents, ([path, content]) => {
          return { path, sha256: createHash('sha256').update(content).digest('hex') }
        }),
      },
      contents,
    })
  }

  const binding: Omit<SkillSourceEvidence, 'entries'> = {
    sourceKey,
    installationId,
    scopeId,
    workspaceId,
    localSyncPrefix,
  }
  const verified = entriesWithContents.sort((left, right) => {
    return left.evidence.skillId.localeCompare(right.evidence.skillId)
  })

  return { binding, entries: verified }
}

export type VerifiedSkillSource = Awaited<ReturnType<typeof pinnedSource>>

export async function verifySkillSyncInput(raw: unknown) {
  const input = inputSchema.safeParse(raw)
  if (!input.success) {
    throw new OperationError('SKILL_SYNC_INPUT_INVALID', 'Use a version 1 Skills sync input file.')
  }

  const keys = new Set<string>()
  const sources: VerifiedSkillSource[] = []
  const unavailable: { sourceKey: string; reason: string }[] = []
  for (const source of input.data.sources) {
    if (keys.has(source.sourceKey)) {
      throw new OperationError(
        'SKILL_SYNC_INPUT_INVALID',
        'Provide each configured MCP source once.',
      )
    }
    keys.add(source.sourceKey)
    if ('unavailable' in source) {
      unavailable.push({ sourceKey: source.sourceKey, reason: 'Source unavailable.' })
      continue
    }

    const [error, complete] = await tryCatch(() => pinnedSource(source))
    if (error) {
      unavailable.push({ sourceKey: source.sourceKey, reason: badCatalog().message })
    } else {
      sources.push(complete)
    }
  }

  return { sources, unavailable }
}
