import { clientGrantSavePath } from '@patchbay/contracts'
import { OperationError, tryCatch } from '@patchbay/utils'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { assertCollaborativeMutation } from './collaborative-request.js'

export function createClientGrantAdapter<Authority>(
  clients: {
    saveGrant(authority: Authority, input: unknown): Promise<unknown>
    removeGrant(authority: Authority, input: unknown): Promise<unknown>
  },
  identity: { clientAuthority(headers: Headers): Promise<Authority> },
  origin: string,
) {
  const app = new Hono()
  // A single Connection can expose thousands of observed tools.
  const limit = bodyLimit({
    maxSize: 1024 * 1024,
    onError: (c) => {
      return c.json(
        { error: { code: 'INPUT_TOO_LARGE', message: 'Submit a smaller Client grant change.' } },
        413,
      )
    },
  })

  app.on(['PATCH', 'DELETE'], clientGrantSavePath, limit, async (c) => {
    const request = c.req.raw
    assertCollaborativeMutation(request.headers, origin)
    const authority = await identity.clientAuthority(request.headers)
    const [error, input] = await tryCatch((): Promise<unknown> => request.json())

    if (error) {
      throw new OperationError('INPUT_INVALID', 'Submit a JSON Client grant change.')
    }

    if (request.method === 'DELETE') {
      await clients.removeGrant(authority, input)
    } else {
      await clients.saveGrant(authority, input)
    }

    return c.body(null, 204)
  })

  return app
}
