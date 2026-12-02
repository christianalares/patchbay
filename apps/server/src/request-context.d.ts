import type {
  CollaborativeAuthentication,
  Installation,
  PostgresAuthentication,
  PostgresInstallation,
} from '@patchbay/services'
import type { readConfiguration } from '../runtime/configuration'
import type { OwnerAdapter } from '../runtime/owner-adapter'

declare module '@tanstack/react-router' {
  interface Register {
    server: {
      requestContext: {
        installationStatus: () =>
          | ReturnType<Installation['getStatus']>
          | Promise<ReturnType<Installation['getStatus']>>
        identity: Pick<
          PostgresAuthentication,
          | 'currentWorkspace'
          | 'issueAccountInvitation'
          | 'inspectInvitation'
          | 'listAccountInvitations'
          | 'manageAccountInvitation'
          | 'readConfirmation'
          | 'workspaces'
          | 'publicSignupAllowed'
          | 'invitations'
        > | null
        operatorRecoveryAvailable: boolean
        providerIntegrations: boolean
        workspaceCapabilities: {
          administration: boolean
          bots: boolean
          toolClassification: boolean
        }
        workspaceServices?: {
          identity: Pick<PostgresAuthentication, 'connectionAuthority' | 'clientAuthority'>
          recentActivity: PostgresInstallation['tools']['recentActivity']
          connections: PostgresInstallation['connections']
          memberConnectionGrants: PostgresInstallation['memberConnectionGrants']
          bots: PostgresInstallation['bots']
          botConnectionGrants: PostgresInstallation['botConnectionGrants']
          userClients: PostgresInstallation['userClients']
        }
        requireSqlite: () => {
          installation: Installation
          ownerAuth: OwnerAdapter
          collaborativeAuth: Pick<
            CollaborativeAuthentication,
            'clientAuthority' | 'connectionAuthority' | 'invitations' | 'workspaces'
          > | null
        }
        peer: string
        origin: string
        consumerOrigin: string
        publicConsumer:
          | Extract<
              Awaited<ReturnType<typeof readConfiguration>>['publicIngress'],
              { kind: 'access-group' }
            >
          | undefined
        upstreamOAuthDevelopment: boolean
      }
    }
  }
}
