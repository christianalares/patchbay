import type { PostgresAuthentication, PostgresInstallation } from '@patchbay/services'

declare module '@tanstack/react-router' {
  interface Register {
    server: {
      requestContext: {
        installationStatus: PostgresInstallation['getStatus']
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
          toolClassification: boolean
        }
        workspaceServices?: {
          identity: Pick<PostgresAuthentication, 'connectionAuthority' | 'clientAuthority'>
          recentActivity: PostgresInstallation['tools']['recentActivity']
          connections: PostgresInstallation['connections']
          memberConnectionGrants: PostgresInstallation['memberConnectionGrants']
          userClients: PostgresInstallation['userClients']
          skills: PostgresInstallation['skills']
        }
        peer: string
        origin: string
        consumerOrigin: string
      }
    }
  }
}
