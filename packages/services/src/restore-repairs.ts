import {
  type RestoreReport,
  restoreConnectionReviewSchema,
  restoreGroupReviewSchema,
  restoreReportSchema,
  restoreWorkspaceConnectionReviewSchema,
} from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import { eq, sql } from 'drizzle-orm'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import type { z } from 'zod'
import type { BackupFence } from './backup-fence.js'
import { canonical, digest } from './catalog-validation.js'
import type { WorkspaceConnectionAuthority } from './connection-authority.js'
import { requireWorkspaceConnection } from './connection-authority.js'
import type { createOwnerService, OwnerAuthority } from './owner.js'
import { serializeRestoreReport } from './restore-format.js'
import { accessGroup, connection, restoreState, workspace } from './schema.js'

export function restoreReport(db: BetterSQLite3Database) {
  const saved = db.select().from(restoreState).get()

  return saved ? restoreReportSchema.parse(saved.value) : null
}
export function restoreCatalogPending(db: BetterSQLite3Database) {
  const state = restoreReport(db)?.catalog.state

  return state !== undefined && !['unconfigured', 'repaired'].includes(state)
}

export function restoreReviewRequired() {
  return new OperationError(
    'RESTORE_REVIEW_REQUIRED',
    'Review the exact archived policy or Connection binding before enrollment, discovery, credential use or dispatch. OAuth requires fresh consent and static credentials require a bounded test.',
  )
}
export function restoreGroupReady(db: BetterSQLite3Database, id: string) {
  return restoreReport(db)?.groups.find((group) => group.id === id)?.state !== 'review-required'
}
export function restrictedRestoredWorkspaceIds() {
  return sql`
    SELECT json_extract(policy.value, '$.id') AS id
    FROM ${restoreState}, json_each(${restoreState.value}, '$.collaborative.workspaces') AS policy
    WHERE json_extract(policy.value, '$.state') = 'review-required'
  `
}
export function restrictedRestoredWorkspaces(db: BetterSQLite3Database) {
  const rows = db.all<{ id: string }>(restrictedRestoredWorkspaceIds())

  return new Set(rows.map(({ id }) => id))
}
export function restoreConnectionRepair(db: BetterSQLite3Database, id: string) {
  const repair = db.get<{ value: string }>(sql`
    SELECT repair.value
    FROM ${restoreState}, json_each(${restoreState.value}, '$.connections') AS repair
    WHERE json_extract(repair.value, '$.id') = ${id}
  `)

  return repair
    ? restoreReportSchema.shape.connections.element.parse(JSON.parse(repair.value))
    : undefined
}
export function restoreConnectionReady(db: BetterSQLite3Database, id: string) {
  const repair = restoreConnectionRepair(db, id)

  return !repair || repair.state === 'repaired'
}
export function unrepairedConnectionIds() {
  return sql`
    SELECT json_extract(repair.value, '$.id')
    FROM ${restoreState}, json_each(${restoreState.value}, '$.connections') AS repair
    WHERE json_extract(repair.value, '$.id') IS NOT NULL
      AND json_extract(repair.value, '$.state') IS NOT 'repaired'
  `
}
export function restoreConnectionGate(
  db: BetterSQLite3Database,
  id: string,
  purpose: 'use' | 'test' | 'consent' | 'setup' = 'use',
) {
  const repair = restoreConnectionRepair(db, id)

  if (
    repair &&
    repair.state !== 'repaired' &&
    !(purpose === 'test' && repair.state === 'test-required') &&
    !(purpose === 'consent' && repair.state === 'consent-required') &&
    !(purpose === 'setup' && ['test-required', 'consent-required'].includes(repair.state))
  ) {
    throw restoreReviewRequired()
  }
}
export function updateRestoreReport(
  db: BetterSQLite3Database,
  change: (report: RestoreReport) => void,
) {
  const report = restoreReport(db)
  if (report) {
    change(report)
    db.update(restoreState)
      .set({ value: sql`${serializeRestoreReport(report)}` })
      .where(eq(restoreState.singleton, 1))
      .run()
  }
}
export function restoredConnectionVerified(
  db: BetterSQLite3Database,
  id: string,
  kind: 'test' | 'consent',
) {
  updateRestoreReport(db, (report) => {
    const repair = report.connections.find((saved) => saved.id === id)
    if (
      repair &&
      ((kind === 'test' && repair.state === 'test-required') ||
        (kind === 'consent' && repair.state === 'consent-required'))
    ) {
      repair.state = kind === 'consent' ? 'test-required' : 'repaired'
    }
  })
}
function reviewInput<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const parsed = schema.safeParse(input)

  if (!parsed.success) {
    throw new OperationError(
      'INPUT_INVALID',
      'Confirm the exact current recovery bindings with current Owner password proof.',
    )
  }

  return parsed.data
}

export function workspaceConnectionReviewBinding(
  repair: RestoreReport['connections'][number],
  saved: Pick<typeof connection.$inferSelect, 'endpoint' | 'network' | 'revision'>,
  exportTime: string,
  personal: boolean,
) {
  const evidence = repair.workspaceEvidence
  return {
    id: repair.id,
    category: repair.category,
    endpoint: saved.endpoint,
    network: saved.network,
    account: repair.account,
    resource: repair.resource,
    newCallback: repair.newCallback,
    oauthSetup: repair.oauthSetup,
    providerBindings: evidence?.providerBindings ?? [],
    coupling:
      'Shared provider apps or accounts may couple grants. Review and repair each Connection independently.',
    revision: saved.revision,
    exportTime,
    ...(personal ? { personalBotGrants: evidence?.personalBotGrants ?? null } : {}),
  }
}

export function createRestoreRepairService(
  db: BetterSQLite3Database,
  owner: ReturnType<typeof createOwnerService>,
  work: BackupFence,
  coordinator: ReturnType<typeof import('./consumer-coordinator.js').createConsumerCoordinator>,
) {
  function workspaceConnectionReview(authority: WorkspaceConnectionAuthority, id: string) {
    authority.assertWorkspace('manage')
    const saved = requireWorkspaceConnection(db, authority.workspaceId, id)
    const report = restoreReport(db)
    const repair = report?.connections.find((entry) => entry.id === id)

    if (!report || repair?.state !== 'review-required') {
      return null
    }

    const personal =
      db
        .select({ owner: workspace.personalOwnerId })
        .from(workspace)
        .where(eq(workspace.id, authority.workspaceId))
        .get()?.owner === authority.userId
    const evidence = repair.workspaceEvidence

    if (evidence && evidence.workspaceId !== authority.workspaceId) {
      throw restoreReviewRequired()
    }

    const binding = workspaceConnectionReviewBinding(repair, saved, report.exportTime, personal)

    return {
      ...binding,
      bindingDigest: digest(canonical([authority.workspaceId, binding])),
    }
  }

  return {
    workspaceConnectionReview,
    reviewWorkspaceConnection(authority: WorkspaceConnectionAuthority, input: unknown) {
      return work.run(() => {
        return coordinator.run(() => {
          return db.transaction(() => {
            const parsed = restoreWorkspaceConnectionReviewSchema.safeParse(input)

            if (!parsed.success) {
              throw restoreReviewRequired()
            }

            const { id, revision, bindingDigest } = parsed.data
            const review = workspaceConnectionReview(authority, id)

            if (!review || review.revision !== revision || review.bindingDigest !== bindingDigest) {
              throw restoreReviewRequired()
            }

            updateRestoreReport(db, (report) => {
              const repair = report.connections.find((entry) => entry.id === id)
              if (repair) {
                repair.state =
                  repair.category === 'oauth-fresh-consent' ? 'consent-required' : 'test-required'
              }
            })

            return { reviewed: true, id }
          })
        })
      })
    },
    status(authority: OwnerAuthority) {
      authority.assert()

      return restoreReport(db)
    },
    async group(authority: OwnerAuthority, input: unknown, peer: string) {
      return work.run(async () => {
        const parsed = reviewInput(restoreGroupReviewSchema, input)
        const proof = await owner.verifyCurrentPassword(parsed.currentPassword, peer, authority)

        return coordinator.run(() => {
          proof.assert()
          const group = db.select().from(accessGroup).where(eq(accessGroup.id, parsed.id)).get()

          if (!group || group.revision !== parsed.revision) {
            throw restoreReviewRequired()
          }

          updateRestoreReport(db, (report) => {
            const repair = report.groups.find((saved) => saved.id === group.id)
            if (repair) {
              repair.state = 'reviewed'
              repair.revision = group.revision
            }
          })

          return { reviewed: true, id: group.id }
        })
      })
    },
    async connection(authority: OwnerAuthority, input: unknown, peer: string) {
      return work.run(async () => {
        const parsed = reviewInput(restoreConnectionReviewSchema, input)
        const proof = await owner.verifyCurrentPassword(parsed.currentPassword, peer, authority)

        return coordinator.run(() => {
          proof.assert()
          const saved = db.select().from(connection).where(eq(connection.id, parsed.id)).get()
          const report = restoreReport(db)
          const repair = report?.connections.find((entry) => entry.id === parsed.id)

          if (
            !saved ||
            !repair ||
            saved.revision !== parsed.revision ||
            saved.endpoint !== parsed.endpoint ||
            saved.network !== parsed.network ||
            repair.account !== parsed.account ||
            repair.resource !== parsed.resource
          ) {
            throw restoreReviewRequired()
          }

          if (
            saved.credentialType === 'oauth' &&
            canonical(parsed.oauthSetup ?? null) !== canonical(repair.oauthSetup)
          ) {
            throw restoreReviewRequired()
          }

          updateRestoreReport(db, (report) => {
            const current = report.connections.find((entry) => entry.id === saved.id)
            if (current) {
              current.state =
                current.category === 'oauth-fresh-consent' ? 'consent-required' : 'test-required'
            }
          })

          return {
            reviewed: true,
            id: saved.id,
            required: repair.category === 'oauth-fresh-consent' ? 'fresh-consent' : 'test',
          }
        })
      })
    },
  }
}
