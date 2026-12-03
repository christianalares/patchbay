export const consumerScopes = ['mcp', 'offline_access']
export const consumerAuthMethods = ['none', 'client_secret_basic', 'client_secret_post'] as const
export const consumerContentSecurityPolicy =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"

import type { Installation, PostgresInstallation } from '@patchbay/services'

export type ConsumerService = Omit<Installation['consumer'], 'protocol'>
export type UserClients =
  | NonNullable<Installation['userClients']>
  | PostgresInstallation['userClients']
export type ConsumerProtocolService = ConsumerService | UserClients

export type ConsumerProtocolProfile = {
  acceptsResource: (resource: unknown) => boolean
  accountAvailable: (id: string) => boolean | Promise<boolean>
} & (
  | { kind: 'personal' }
  | {
      kind: 'group'
      groupAccountForResource: (resource: unknown) => string | undefined
    }
)
