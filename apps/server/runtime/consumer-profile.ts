export const consumerScopes = ['mcp', 'offline_access']
export const consumerAuthMethods = ['none', 'client_secret_basic', 'client_secret_post'] as const
export const consumerContentSecurityPolicy =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"

import type { PostgresInstallation } from '@patchbay/services'

export type UserClients = PostgresInstallation['userClients']

export type ConsumerProtocolProfile = {
  acceptsResource: (resource: unknown) => boolean
  accountAvailable: (id: string) => boolean | Promise<boolean>
}
