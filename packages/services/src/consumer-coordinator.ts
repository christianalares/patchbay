import { OperationError } from '@patchbay/utils'
import type { BackupFence } from './backup-fence.js'

export function consumerBusy() {
  return Object.assign(
    new OperationError('CONSUMER_BUSY', 'Consumer authorization is busy. Retry after one second.'),
    { retryAfterSeconds: 1 },
  )
}

/** Orders bounded protocol mutations and live authority changes in one installation. */
export function createConsumerCoordinator(
  work: BackupFence,
  assertAvailable?: () => void,
  coordinate?: <T>(operation: () => T | Promise<T>, waitMs: number) => Promise<T>,
) {
  let tail: Promise<unknown> = Promise.resolve()
  let pending = 0

  return {
    async run<T>(operation: () => T | Promise<T>): Promise<T> {
      return work.run(async () => {
        if (pending >= 64) {
          throw consumerBusy()
        }

        pending++
        const deadline = performance.now() + 5000
        let cancelled = false
        let timer: ReturnType<typeof setTimeout> | undefined
        const timeout = new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            cancelled = true
            reject(consumerBusy())
          }, 5000)
        })
        const admit = () => {
          if (cancelled || performance.now() >= deadline) {
            throw consumerBusy()
          }
          clearTimeout(timer)
          assertAvailable?.()
          return operation()
        }
        const current = tail
          .then(() => {
            const waitMs = Math.ceil(deadline - performance.now())
            if (waitMs <= 0) {
              throw consumerBusy()
            }
            return coordinate ? coordinate(admit, waitMs) : admit()
          })
          .finally(() => {
            clearTimeout(timer)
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
