import { randomUUID } from 'node:crypto'
import { isOperationError, OperationError, tryCatch } from '@patchbay/utils'
import { and, eq, gt, lt } from 'drizzle-orm'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import type { BackupFence } from './backup-fence.js'
import type { createConsumerCoordinator } from './consumer-coordinator.js'
import { consumerAttempt } from './schema.js'

export const toolAttemptWindowMs = 60_000

export function assertToolConcurrency(total: number, forAuthorization: number) {
  if (total >= 16 || forAuthorization >= 4) {
    throw toolCapacityFailure()
  }
}

export function assertToolAttemptLimit(attempts: { peer: string }[], authorizationId: string) {
  if (
    attempts.length >= 600 ||
    attempts.filter(({ peer }) => peer === authorizationId).length >= 120
  ) {
    throw toolCapacityFailure()
  }
}

export function toolCapacityFailure() {
  return Object.assign(
    new OperationError('SERVER_BUSY', 'Tool calls are busy. Retry after one second.'),
    { retryAfterSeconds: 1 },
  )
}

export function serverStoppingFailure() {
  return new OperationError('SERVER_STOPPING', 'The server is stopping.')
}

export function createToolExecution(
  reserve: (id: string, authorizationId: string) => void | Promise<void | (() => Promise<void>)>,
  coordinator: ReturnType<typeof createConsumerCoordinator>,
  work: BackupFence,
) {
  const active = new Map<string, { authorizationId: string; controller: AbortController }>()
  let stopping = false

  return {
    closeAdmission() {
      stopping = true
    },
    abortAll() {
      stopping = true
      for (const entry of active.values()) {
        entry.controller.abort(serverStoppingFailure())
      }
    },
    async run<T>(
      authorizationId: string,
      callerSignal: AbortSignal,
      operation: (execution: {
        signal: AbortSignal
        deadline: number
        assertCurrent: () => void
        markDispatched: () => void
      }) => Promise<T>,
    ) {
      work.assertAdmission()
      const id = randomUUID()
      let dispatched = false
      const controller = new AbortController()
      const deadline = Date.now() + 60_000
      const release = await coordinator.run(async () => {
        if (stopping) {
          throw serverStoppingFailure()
        }

        const forAuthorization = [...active.values()].filter(
          (entry) => entry.authorizationId === authorizationId,
        )
        assertToolConcurrency(active.size, forAuthorization.length)
        const release = await reserve(id, authorizationId)
        active.set(id, { authorizationId, controller })
        return release
      })
      const signal = AbortSignal.any([controller.signal, callerSignal])
      const timer = setTimeout(
        () => {
          return controller.abort(
            new OperationError(
              'CALL_TIMEOUT',
              'The tool call exceeded its total time budget. Inspect provider state before retrying.',
            ),
          )
        },
        Math.max(1, deadline - Date.now()),
      )
      const assertCurrent = () => {
        if (!active.has(id) || signal.aborted) {
          throw signal.reason instanceof OperationError
            ? signal.reason
            : new OperationError(
                'CALL_CANCELLED',
                'The tool call was cancelled. Inspect provider state before retrying.',
              )
        }

        if (Date.now() >= deadline) {
          throw new OperationError(
            'CALL_TIMEOUT',
            'The tool call exceeded its total time budget. Inspect provider state before retrying.',
          )
        }
      }
      let abort = () => {}
      const cancelled = new Promise<never>((_resolve, reject) => {
        abort = () => {
          return reject(
            signal.reason instanceof OperationError
              ? signal.reason
              : new OperationError(
                  'CALL_CANCELLED',
                  'The tool call was cancelled. Inspect provider state before retrying.',
                ),
          )
        }
        signal.addEventListener('abort', abort, { once: true })
      })
      try {
        assertCurrent()
        const [error, value] = await tryCatch(() => {
          return Promise.race([
            work.run((handoff) => {
              return operation({
                signal,
                deadline,
                assertCurrent,
                markDispatched: () => {
                  work.assertAdmission()
                  dispatched = true
                  handoff()
                },
              })
            }),
            cancelled,
          ])
        })

        if (error) {
          throw isOperationError(error)
            ? Object.assign(error, {
                correlationId: id,
                mayHaveExecuted: dispatched,
              })
            : Object.assign(
                new OperationError('INTERNAL_ERROR', 'The tool call could not complete.'),
                { correlationId: id, mayHaveExecuted: dispatched },
              )
        }

        const [completionError] = await tryCatch(assertCurrent)

        if (completionError) {
          throw Object.assign(completionError, {
            correlationId: id,
            mayHaveExecuted: dispatched,
          })
        }

        return value
      } finally {
        clearTimeout(timer)
        signal.removeEventListener('abort', abort)
        controller.abort()
        active.delete(id)
        if (release) {
          // A lost database connection leaves a reservation only until the call deadline.
          // Preserve the provider outcome if cleanup fails after a handoff.
          await tryCatch(release)
        }
      }
    },
  }
}

export function sqliteToolAttempts(db: BetterSQLite3Database) {
  return (id: string, authorizationId: string) => {
    const attempts = db
      .select()
      .from(consumerAttempt)
      .where(
        and(
          eq(consumerAttempt.purpose, 'tool-call'),
          gt(consumerAttempt.attemptedAt, Date.now() - toolAttemptWindowMs),
        ),
      )
      .all()

    assertToolAttemptLimit(attempts, authorizationId)

    db.transaction(() => {
      db.delete(consumerAttempt)
        .where(
          and(
            eq(consumerAttempt.purpose, 'tool-call'),
            lt(consumerAttempt.attemptedAt, Date.now() - toolAttemptWindowMs),
          ),
        )
        .run()
      db.insert(consumerAttempt)
        .values({
          id,
          purpose: 'tool-call',
          peer: authorizationId,
          attemptedAt: Date.now(),
        })
        .run()
    })
  }
}
