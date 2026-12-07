import { clientGrantToolLimit, personalClientRevokeSchema } from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import type { ClientConnectionGrants } from './client-connection-grants.js'
import { effectiveObservedToolPolicy } from './tool-policy.js'

// A 4,096-tool grant can exceed SQLite's generic restore column limit.
export const maxSqliteClientGrantBytes = 1024 * 1024

type Tool = Parameters<typeof effectiveObservedToolPolicy>[1] & { id: string }
type MemberGrant = {
  mode: Parameters<typeof effectiveObservedToolPolicy>[0]
  selections: Record<string, NonNullable<Parameters<typeof effectiveObservedToolPolicy>[2]>>
}

export function createClientGrantSnapshot(authorizationId: string) {
  const grants: ClientConnectionGrants = {}
  let toolCount = 0

  return {
    grants,
    include(connectionId: string, tools: Tool[] = [], member?: MemberGrant) {
      const selections: ClientConnectionGrants[string] = {}
      for (const tool of tools) {
        if (
          !tool.fingerprint ||
          tool.observationRevision < 1 ||
          !effectiveObservedToolPolicy(member?.mode ?? 'all', tool, member?.selections[tool.id])
            .allowed
        ) {
          continue
        }

        toolCount += 1
        if (toolCount > clientGrantToolLimit) {
          throw clientGrantCutoverTooLarge(authorizationId)
        }

        selections[tool.id] = {
          selectedFingerprint: tool.fingerprint,
          selectedRevision: tool.observationRevision,
        }
      }

      grants[connectionId] = selections
    },
  }
}

export function hasSavedClientGrantCredential(
  saved: Pick<
    typeof import('./schema.js').connection.$inferSelect,
    | 'credentialStatus'
    | 'credentialType'
    | 'encryptedCredential'
    | 'oauthRefreshPending'
    | 'credentialScopes'
  >,
) {
  return (
    saved.credentialStatus === 'ready' &&
    !saved.oauthRefreshPending &&
    (saved.credentialType === 'none' || !!saved.encryptedCredential) &&
    saved.credentialScopes.every(({ credentialStatus }) => credentialStatus === 'ready')
  )
}

export function clientGrantCutoverTooLarge(id: string) {
  const identifier = personalClientRevokeSchema.safeParse({ authorizationId: id })
  const client = identifier.success
    ? `Client Authorization ${identifier.data.authorizationId}`
    : 'A Client Authorization'

  return new OperationError(
    'CLIENT_GRANT_LIMIT',
    `${client} exceeds the upgrade limit of 4,096 tools or the supported backup record size. Return to the prior Patchbay release and narrow this Client's Workspace access, or revoke it there and reconnect it after upgrading.`,
  )
}
