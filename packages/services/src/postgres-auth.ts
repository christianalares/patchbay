import { drizzleAdapter } from '@better-auth/drizzle-adapter'
import { workspaceIdSchema } from '@patchbay/contracts'
import type { BetterAuthOptions, DBAdapter, DBTransactionAdapter } from 'better-auth'
import { and, eq } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import type { CollaborativeAuthentication } from './collaborative-auth.js'
import { personalWorkspaceSummary, workspaceUnavailable } from './collaborative-workspaces.js'
import { createGitHubAuthentication } from './github-authentication.js'
import type { OperatorSetup } from './operator-setup.js'
import type { PostgresDatabase } from './postgres-database.js'
import {
  collaborativeAccount,
  collaborativeSession,
  collaborativeUser,
  collaborativeVerification,
  workspace,
} from './postgres-schema.js'
import { serializeAuthAdapter } from './serialize-auth-adapter.js'

export function createPostgresAuthentication(
  storage: PostgresDatabase,
  key: Buffer,
  installationId: string,
  authorityEpoch: string,
  setup: OperatorSetup,
  config: { origin: string; clientId: string; clientSecret: string },
) {
  function adapt(db: NodePgDatabase, options: BetterAuthOptions) {
    return drizzleAdapter(db, {
      provider: 'pg',
      schema: {
        user: collaborativeUser,
        account: collaborativeAccount,
        session: collaborativeSession,
        verification: collaborativeVerification,
      },
    })(options)
  }

  function adapter(options: BetterAuthOptions): DBAdapter {
    const base = adapt(storage.db, options)

    return {
      ...serializeAuthAdapter(base, (operation) => storage.run(() => operation())),
      transaction<T>(callback: (tx: DBTransactionAdapter) => Promise<T>) {
        // Bind Better Auth and the Personal Workspace hook to the same transaction.
        return storage.transaction((tx) => callback(adapt(tx, options)))
      },
    }
  }

  function personalWorkspace(userId: string) {
    return storage.run(async (db) => {
      const [personal] = await db
        .select({ id: workspace.id })
        .from(workspace)
        .where(eq(workspace.personalOwnerId, userId))

      return personal
    })
  }

  const { identity, requireSession } = createGitHubAuthentication(
    key,
    installationId,
    authorityEpoch,
    setup,
    {
      adapter,
      serialize: (operation) => Promise.resolve().then(operation),
      transaction: (operation) => storage.transaction(() => operation()),
      registeredGitHubUser(accountId) {
        return storage.run(async (db) => {
          const [registered] = await db
            .select({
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

          return registered
        })
      },
      async createPersonalWorkspace(id, userId) {
        await storage.requireTransaction().insert(workspace).values({ id, personalOwnerId: userId })
      },
      personalWorkspace,
    },
    config,
  )

  async function requirePersonalWorkspace(headers: Headers) {
    const { user } = await requireSession(headers)
    const personal = await personalWorkspace(user.id)

    if (!personal) {
      throw workspaceUnavailable()
    }

    return personalWorkspaceSummary(personal.id)
  }

  const workspaces: Pick<CollaborativeAuthentication['workspaces'], 'list' | 'inspect'> = {
    async list(headers) {
      return { personal: await requirePersonalWorkspace(headers), shared: [] }
    },
    async inspect(input, headers, expectedPersonalId) {
      const personal = await requirePersonalWorkspace(headers)
      const requested = workspaceIdSchema.safeParse(input)

      if (
        !requested.success ||
        requested.data.id !== personal.id ||
        (expectedPersonalId !== undefined && expectedPersonalId !== personal.id)
      ) {
        throw workspaceUnavailable()
      }

      return personal
    },
  }

  return { ...identity, workspaces }
}

export type PostgresAuthentication = ReturnType<typeof createPostgresAuthentication>
