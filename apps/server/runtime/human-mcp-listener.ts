import { createServer } from 'node:http'
import { getRequestListener } from '@hono/node-server'
import type { createConsumerAdapter } from './consumer-adapter.js'
import { patchbayIconPath } from './consumer-resource.js'
import { ownerFailure, ownerFailureStatus } from './owner-failure.js'

export function createHumanMcpListener(
  resource: Awaited<ReturnType<typeof createConsumerAdapter>>['fetch'],
  isReady: () => boolean,
) {
  const listener = getRequestListener(
    async (request, { incoming }) => {
      const response = await resource(
        request,
        incoming.rawHeaders,
        incoming.socket.remoteAddress,
        incoming.url?.split('?')[0],
      )
      if (response && !response.headers.has('Cache-Control')) {
        response.headers.set('Cache-Control', 'private, no-store')
      }

      return response ?? new Response(null, { status: 404 })
    },
    {
      errorHandler(error) {
        const failure = ownerFailure(error)

        return new Response(null, {
          status: ownerFailureStatus(failure.code),
          headers: { 'Cache-Control': 'no-store' },
        })
      },
    },
  )

  const server = createServer((request, response) => {
    const path = request.url?.split('?')[0]
    // Match the raw path before the HTTP adapter parses or normalizes the URL.
    if (
      path !== '/mcp' &&
      path !== '/.well-known/oauth-protected-resource/mcp' &&
      path !== patchbayIconPath
    ) {
      response.writeHead(404, { 'Cache-Control': 'no-store' }).end()

      return
    }

    if (!isReady()) {
      response.writeHead(503, { 'Cache-Control': 'no-store' }).end()

      return
    }

    return listener(request, response)
  })
  // Keep all parsed headers available for the duplicate Host check.
  server.maxHeadersCount = 0

  return server
}
