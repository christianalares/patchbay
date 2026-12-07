import { workspaceIdSchema } from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import { and, eq } from 'drizzle-orm'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { createAccountInvitations } from './account-invitations.js'
import type { createCollaborativeAuthDatabase } from './collaborative-auth-database.js'
import { collaborativeAccount, collaborativeUser, workspace } from './collaborative-schema.js'
import {
  createCollaborativeWorkspaces,
  findPersonalWorkspace,
  githubPersonalWorkspace,
  requireWorkspaceAccess,
} from './collaborative-workspaces.js'
import type { WorkspaceConnectionAuthority } from './connection-authority.js'
import type { createConsumerCoordinator } from './consumer-coordinator.js'
import {
  authHeaders,
  createGitHubAuthentication,
  type GitHubAuthenticationConfig,
} from './github-authentication.js'
import type { OperatorSetup } from './operator-setup.js'
import { sqliteInvitationStore } from './sqlite-invitation-store.js'
import type { UserClientAuthority } from './user-client-authorizations.js'
import { bindWorkspaceInvitations, createWorkspaceInvitations } from './workspace-invitations.js'

export function createCollaborativeAuthentication(
  db: BetterSQLite3Database,
  key: Buffer,
  installationId: string,
  authorityEpoch: string,
  setup: OperatorSetup,
  persistence: ReturnType<typeof createCollaborativeAuthDatabase>,
  coordinator: ReturnType<typeof createConsumerCoordinator>,
  config: GitHubAuthenticationConfig,
) {
  const invitationStore = sqliteInvitationStore(db)
  const invitations = createWorkspaceInvitations(invitationStore, persistence)
  const accountInvitations = createAccountInvitations(invitationStore)
  const { identity, auth, requireSession, browserSession } = createGitHubAuthentication(
    key,
    installationId,
    authorityEpoch,
    setup,
    {
      ...persistence,
      registeredGitHubUser(accountId) {
        return persistence.serialize(() => {
          return db
            .select({
              userId: collaborativeUser.id,
              email: collaborativeUser.email,
              emailVerified: collaborativeUser.emailVerified,
            })
            .from(collaborativeAccount)
            .innerJoin(collaborativeUser, eq(collaborativeAccount.userId, collaborativeUser.id))
            .where(
              and(
                eq(collaborativeAccount.providerId, 'github'),
                eq(collaborativeAccount.accountId, accountId),
              ),
            )
            .get()
        })
      },
      createPersonalWorkspace(id, userId) {
        db.insert(workspace).values({ id, personalOwnerId: userId }).run()
      },
      personalWorkspace(userId) {
        return persistence.serialize(() => findPersonalWorkspace(db, userId))
      },
    },
    config,
    { invitations, accountInvitations },
  )

  async function clientSession(headers: Headers) {
    const proof = await browserSession(headers)

    if (!proof) {
      return null
    }

    const personal = await persistence.serialize(() => {
      return githubPersonalWorkspace(db, proof.user.id)
    })

    if (!personal) {
      return null
    }

    return {
      userId: proof.user.id,
      sessionId: proof.session.id,
      githubLogin: proof.user.name,
      personalId: personal.id,
    }
  }

  async function connectionAuthority(
    id: string,
    headers: Headers,
    expectedPersonalId?: string,
  ): Promise<WorkspaceConnectionAuthority> {
    const proof = await requireSession(headers)
    const parsed = workspaceIdSchema.safeParse({ id })

    if (!parsed.success) {
      throw new OperationError('WORKSPACE_UNAVAILABLE', 'Workspace not found.')
    }

    const workspaceId = parsed.data.id
    const userId = proof.user.id
    const sessionId = proof.session.id
    const memberId = await persistence.serialize(() => {
      return requireWorkspaceAccess(db, workspaceId, userId, 'read')
    })

    return {
      workspaceId,
      userId,
      sessionId,
      epoch: authorityEpoch,
      assertWorkspace(access) {
        persistence.assertActiveSession(userId, sessionId)

        if (
          expectedPersonalId !== undefined &&
          findPersonalWorkspace(db, userId)?.id !== expectedPersonalId
        ) {
          throw new OperationError('WORKSPACE_UNAVAILABLE', 'Workspace not found.')
        }

        const currentMemberId = requireWorkspaceAccess(db, workspaceId, userId, access)

        if (currentMemberId !== memberId) {
          throw new OperationError(
            'WORKSPACE_UNAVAILABLE',
            'Your Workspace membership changed. Reopen the Workspace and try again.',
          )
        }
      },
    }
  }

  function workspaceOperations(headers: Headers) {
    return createCollaborativeWorkspaces(db, persistence, {
      async requireUser() {
        const proof = await requireSession(headers)

        return proof.user.id
      },
      createOrganization(name, slug) {
        // The selected Workspace belongs to the current request, not the session.
        return auth.api.createOrganization({
          headers: authHeaders(headers),
          body: { name, slug, keepCurrentActiveOrganization: true },
        })
      },
      renameOrganization(id, name) {
        return auth.api.updateOrganization({
          headers: authHeaders(headers),
          body: { organizationId: id, data: { name } },
        })
      },
    })
  }

  const workspaces = {
    members(id: string, headers: Headers, expectedPersonalId?: string) {
      return workspaceOperations(headers).members(id, expectedPersonalId)
    },
    removeMember(input: unknown, headers: Headers, expectedPersonalId?: string) {
      return coordinator.run(() => {
        return workspaceOperations(headers).removeMember(input, expectedPersonalId)
      })
    },
    editMemberRole(input: unknown, headers: Headers) {
      return workspaceOperations(headers).editMemberRole(input)
    },
    list(headers: Headers) {
      return workspaceOperations(headers).list()
    },
    inspect(input: unknown, headers: Headers, expectedPersonalId?: string) {
      return workspaceOperations(headers).inspect(input, expectedPersonalId)
    },
    create(input: unknown, headers: Headers) {
      return workspaceOperations(headers).create(input)
    },
    rename(id: string, input: unknown, headers: Headers) {
      return workspaceOperations(headers).rename(id, input)
    },
    editShortcutPrefix(input: unknown, headers: Headers) {
      return workspaceOperations(headers).editShortcutPrefix(input)
    },
  }

  return {
    ...identity,
    clientSession,
    async clientAuthority(headers: Headers): Promise<UserClientAuthority> {
      const user = await clientSession(headers)

      if (!user) {
        throw new OperationError('UNAUTHORIZED', 'Sign in with GitHub to continue.')
      }

      const { userId, personalId, sessionId } = user

      return {
        userId,
        personalId,
        assert() {
          persistence.assertActiveSession(userId, sessionId)

          if (githubPersonalWorkspace(db, userId)?.id !== personalId) {
            throw new OperationError('UNAUTHORIZED', 'Sign in with GitHub to continue.')
          }
        },
      }
    },
    workspaces,
    connectionAuthority,
    invitations: bindWorkspaceInvitations(invitations, browserSession),
  }
}

export type CollaborativeAuthentication = ReturnType<typeof createCollaborativeAuthentication>
