import { resolve } from 'node:path'
import { definePlugin } from 'nitro'
import { staticMiddleware } from 'srvx/static'

// Safari probes the first bytes before playing video. Nitro's default asset
// handler sends the entire file even when the player requests a range.
export default definePlugin((app) => {
  const serveVideo = staticMiddleware({ dir: resolve(import.meta.dirname, '../public') })
  const handle = app.fetch

  app.fetch = (request) => {
    if (new URL(request.url).pathname === '/patchbay.mp4') {
      return serveVideo(request, () => handle(request))
    }

    return handle(request)
  }
})
