import { OperationError } from '@patchbay/utils'
import type { BackupFence } from './backup-fence.js'

/** Orders bounded protocol mutations and live authority changes in one installation. */
export function createConsumerCoordinator(
  work: BackupFence,
  assertAvailable?: () => void,
  coordinate?: <T>(operation: () => T | Promise<T>) => Promise<T>,
) {
  let tail: Promise<unknown> = Promise.resolve()
  let pending = 0
  function busy() {
    return Object.assign(
      new OperationError(
        'CONSUMER_BUSY',
        'Consumer authorization is busy. Retry after one second.',
      ),
      { retryAfterSeconds: 1 },
    )
  }

  return {
    async run<T>(operation: () => T | Promise<T>): Promise<T> {
      return work.run(async () => {
        if (pending >= 64) {
          throw busy()
        }

        pending++
        let cancelled = false
        let timer: ReturnType<typeof setTimeout> | undefined
        const timeout = new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            cancelled = true
            reject(busy())
          }, 5000)
        })
        const current = tail
          .then(() => {
            clearTimeout(timer)

            if (cancelled) {
              throw busy()
            }

            assertAvailable?.()

            return coordinate ? coordinate(operation) : operation()
          })
          .finally(() => {
            pending--
          })
        tail = current.catch(() => undefined)

        return Promise.race([current, timeout])
      })
    },
  }
}

export async function dispatchUnderConsumerAuthority(
  coordinator: ReturnType<typeof createConsumerCoordinator>,
  check: () => Promise<void>,
  start: () => Promise<Response>,
) {
  const { response } = await coordinator.run(async () => {
    await check()

    // The coordinator releases as soon as the native request has started.
    return { response: start() }
  })

  return response
}
