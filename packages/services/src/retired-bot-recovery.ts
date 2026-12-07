import { restoreReportSchema } from '@patchbay/contracts'
import { z } from 'zod'

export const retiredBotTables = ['bot', 'bot_connection_grant', 'bot_token'] as const
export const legacyBotName = z.string().trim().min(1).max(100)
export const legacyBotTokenSuffix = z.string().regex(/^[A-Za-z0-9_-]{4}$/)

export function withoutBotRecoveryEvidence(value: unknown) {
  const report = restoreReportSchema.parse(value)
  let changed = false
  for (const policy of report.collaborative?.workspaces ?? []) {
    const memberGrants = policy.grants.filter(({ subjectKind }) => subjectKind === 'member')
    if (policy.bots.length || memberGrants.length !== policy.grants.length) {
      policy.bots = []
      policy.grants = memberGrants
      changed = true
    }
  }
  for (const repair of report.connections) {
    if (repair.workspaceEvidence?.personalBotGrants !== undefined) {
      delete repair.workspaceEvidence.personalBotGrants
      changed = true
    }
  }

  return changed ? report : undefined
}
