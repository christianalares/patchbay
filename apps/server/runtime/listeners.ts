import { once } from 'node:events'
import type { Server } from 'node:http'
import { OperationError, tryCatch } from '@patchbay/utils'

type Listener = { server: Server; port: number; host: string; portOption: string }

export async function runListeners(
  listeners: Listener[],
  lifecycle: {
    ready: () => Promise<void>
    stop?: () => void
    abort?: () => void
    ownershipLost?: AbortSignal
  },
) {
  let shutdownTimer: ReturnType<typeof setTimeout> | undefined
  const abort = () => {
    lifecycle.abort?.()
    for (const listener of listeners) {
      listener.server.closeAllConnections()
    }
  }
  const shutdown = () => {
    if (!shutdownTimer) {
      lifecycle.stop?.()
      for (const listener of listeners) {
        listener.server.close()
      }
      shutdownTimer = setTimeout(abort, 5_000)
      shutdownTimer.unref()
    }
  }
  const loseOwnership = () => {
    shutdown()
    abort()
  }

  try {
    for (const listener of listeners) {
      lifecycle.ownershipLost?.throwIfAborted()
      const [listenError] = await tryCatch(async () => {
        listener.server.listen(listener.port, listener.host)
        await once(listener.server, 'listening')
      })

      if (listenError) {
        throw new OperationError(
          'LISTEN_FAILED',
          `Could not listen on the configured host/port. Stop the process using that port, choose ${listener.portOption}, or check --host and local permissions.`,
        )
      }
    }

    await lifecycle.ready()
    const closed = listeners.map(({ server }) => once(server, 'close'))
    process.on('SIGINT', shutdown)
    process.on('SIGTERM', shutdown)
    lifecycle.ownershipLost?.addEventListener('abort', loseOwnership, { once: true })
    if (lifecycle.ownershipLost?.aborted) {
      loseOwnership()
    }

    await Promise.all(closed)
    lifecycle.ownershipLost?.throwIfAborted()
  } catch (error) {
    for (const { server } of listeners) {
      await new Promise<void>((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      })
    }
    throw error
  } finally {
    clearTimeout(shutdownTimer)
    process.off('SIGINT', shutdown)
    process.off('SIGTERM', shutdown)
    lifecycle.ownershipLost?.removeEventListener('abort', loseOwnership)
  }
}

export async function reportReady() {
  const send = process.send?.bind(process)
  if (send) {
    await new Promise<void>((resolve, reject) => {
      send({ type: 'patchbay.ready' }, (error) => {
        if (error) {
          reject(error)

          return
        }

        resolve()
      })
    })
  }
}
