import type { RestoreReport } from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import type { connection } from './postgres-schema.js'

export function restoreReviewRequired() {
  return new OperationError(
    'RESTORE_REVIEW_REQUIRED',
    'Review the exact archived policy or Connection binding before enrollment, discovery, credential use or dispatch. OAuth requires fresh consent and static credentials require a bounded test.',
  )
}
export function workspaceConnectionReviewBinding(
  repair: RestoreReport['connections'][number],
  saved: Pick<typeof connection.$inferSelect, 'endpoint' | 'network' | 'revision'>,
  exportTime: string,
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
  }
}
