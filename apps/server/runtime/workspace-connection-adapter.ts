import { connectionRemoveSchema } from '@patchbay/contracts'
import {
  type Installation,
  type PostgresInstallation,
  storageCapabilityUnavailable,
} from '@patchbay/services'
import { OperationError, tryCatch } from '@patchbay/utils'
import { Hono } from 'hono'
import { assertCollaborativeMutation } from './collaborative-request.js'

type WorkspaceConnections = Installation['connections'] | PostgresInstallation['connections']
type Operation = 'list' | 'inspect' | 'create' | 'edit' | 'remove' | 'probe'

export function createWorkspaceConnectionAdapter<Authority>(
  installation: {
    connections: {
      [K in Operation]: (
        authority: Authority,
        ...args: Parameters<WorkspaceConnections[K]> extends [unknown, ...infer Rest] ? Rest : never
      ) => ReturnType<WorkspaceConnections[K]>
    } & Partial<{
      addScope(
        authority: Authority,
        input: unknown,
      ): ReturnType<Installation['connections']['addScope']>
      replaceScope(
        authority: Authority,
        input: unknown,
      ): ReturnType<Installation['connections']['replaceScope']>
    }>
  },
  identity: { connectionAuthority(id: string, headers: Headers): Promise<Authority> },
  origin: string,
) {
  const app = new Hono()
  const { connections } = installation
  const collection = '/api/workspaces/:workspaceId/connections'
  const detail = `${collection}/:id` as const

  async function mutationInput(request: Request) {
    assertCollaborativeMutation(request.headers, origin)
    const [error, input] = await tryCatch((): Promise<unknown> => request.json())

    if (error || typeof input !== 'object' || input === null || Array.isArray(input)) {
      throw new OperationError('INPUT_INVALID', 'Submit a JSON object.')
    }

    return input
  }

  app.get(collection, async (c) => {
    const authority = await identity.connectionAuthority(
      c.req.param('workspaceId'),
      c.req.raw.headers,
    )

    const listed = await connections.list(authority)

    return c.json(listed)
  })

  app.get(detail, async (c) => {
    const authority = await identity.connectionAuthority(
      c.req.param('workspaceId'),
      c.req.raw.headers,
    )

    const saved = await connections.inspect(authority, c.req.param('id'))

    return c.json(saved)
  })

  app.post(collection, async (c) => {
    const input = await mutationInput(c.req.raw)
    const authority = await identity.connectionAuthority(
      c.req.param('workspaceId'),
      c.req.raw.headers,
    )
    const created = await connections.create(authority, input)

    return c.json(created, 201)
  })

  app.patch(detail, async (c) => {
    const input = await mutationInput(c.req.raw)
    const authority = await identity.connectionAuthority(
      c.req.param('workspaceId'),
      c.req.raw.headers,
    )
    const saved = await connections.edit(authority, {
      ...input,
      id: c.req.param('id'),
    })

    return c.json(saved)
  })

  app.delete(detail, async (c) => {
    const input = await mutationInput(c.req.raw)
    const authority = await identity.connectionAuthority(
      c.req.param('workspaceId'),
      c.req.raw.headers,
    )
    const parsed = connectionRemoveSchema.safeParse({
      ...input,
      id: c.req.param('id'),
    })

    if (!parsed.success) {
      throw new OperationError('INPUT_INVALID', 'Supply the current Connection revision.')
    }

    const removed = await connections.remove(authority, parsed.data.id, parsed.data.revision)

    return c.json(removed)
  })

  app.post(`${detail}/scopes`, async (c) => {
    const input = await mutationInput(c.req.raw)
    const authority = await identity.connectionAuthority(
      c.req.param('workspaceId'),
      c.req.raw.headers,
    )
    if (!connections.addScope) {
      throw storageCapabilityUnavailable()
    }
    const saved = await connections.addScope(authority, {
      ...input,
      id: c.req.param('id'),
    })

    return c.json(saved)
  })

  app.patch(`${detail}/scopes/:scopeId`, async (c) => {
    const input = await mutationInput(c.req.raw)
    const authority = await identity.connectionAuthority(
      c.req.param('workspaceId'),
      c.req.raw.headers,
    )
    if (!connections.replaceScope) {
      throw storageCapabilityUnavailable()
    }
    const saved = await connections.replaceScope(authority, {
      ...input,
      id: c.req.param('id'),
      scopeId: c.req.param('scopeId'),
    })

    return c.json(saved)
  })

  app.post(`${detail}/probe`, async (c) => {
    assertCollaborativeMutation(c.req.raw.headers, origin)
    const authority = await identity.connectionAuthority(
      c.req.param('workspaceId'),
      c.req.raw.headers,
    )
    const observed = await connections.probe(authority, c.req.param('id'))

    return c.json(observed)
  })

  return app
}
