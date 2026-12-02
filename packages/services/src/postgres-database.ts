import { AsyncLocalStorage } from 'node:async_hooks'
import { OperationError, tryCatch } from '@patchbay/utils'
import { sql } from 'drizzle-orm'
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { Client } from 'pg'
import { consumerBusy } from './consumer-coordinator.js'

type Database = NodePgDatabase

export async function openPostgresDatabase(
  connectionString: string,
  offlineSignal?: AbortSignal,
  shared = false,
) {
  offlineSignal?.throwIfAborted()
  const options = {
    connectionString,
    connectionTimeoutMillis: 5_000,
    keepAlive: true,
  }
  const client = new Client(options)
  const coordinator = shared ? new Client(options) : undefined
  const lost = new AbortController()
  let closing = false
  const loseOwnership = () => {
    if (!closing) {
      lost.abort(postgresUnavailable())
    }
  }
  client.on('error', loseOwnership)
  client.on('end', loseOwnership)
  coordinator?.on('error', loseOwnership)
  coordinator?.on('end', loseOwnership)

  let closed: Promise<void> | undefined
  const abort = () => {
    lost.abort(postgresUnavailable())
    void close()
  }
  offlineSignal?.addEventListener('abort', abort, { once: true })

  function close() {
    closing = true
    offlineSignal?.removeEventListener('abort', abort)
    closed ??= Promise.all([client.end(), coordinator?.end()]).then(() => {})
    return closed
  }

  const db = drizzle(client)
  const [error, acquired] = await tryCatch(async () => {
    await client.connect()
    await coordinator?.connect()
    await db.execute(sql`SET search_path TO public`)
    await db.execute(sql`SET synchronous_commit TO on`)
    if (offlineSignal) {
      await db.execute(sql`SET statement_timeout TO '60s'`)
      await db.execute(sql`SET lock_timeout TO '5s'`)
      await db.execute(sql`SET time zone 'UTC'`)
    }
    // The two int32 values encode "patchbay". The locking session runs every query.
    const result = await db.execute<{ acquired: boolean }>(
      shared
        ? sql`SELECT pg_catalog.pg_try_advisory_lock_shared(1885434979, 1751277945) AS acquired`
        : sql`SELECT pg_catalog.pg_try_advisory_lock(1885434979, 1751277945) AS acquired`,
    )

    return result.rows[0]?.acquired
  })

  if (error || !acquired || offlineSignal?.aborted) {
    await close()
    offlineSignal?.throwIfAborted()
    throw error
      ? postgresUnavailable()
      : new OperationError(
          'INSTALLATION_BUSY',
          'This PostgreSQL database is already in use by Patchbay. Stop its server before offline changes.',
        )
  }

  // Unrelated requests wait for the current transaction on the sole owning session.
  let settled = Promise.resolve()
  const scope = new AsyncLocalStorage<{ db: Database; active: boolean }>()

  // The consumer coordinator may span several committed transactions and upstream handoff.
  // A separate session holds that lock so ordinary queries keep their per-client ordering.
  async function coordinate<T>(operation: () => T | Promise<T>, waitMs: number): Promise<T> {
    if (!coordinator) {
      return operation()
    }
    await coordinator.query("SELECT pg_catalog.set_config('lock_timeout', $1, false)", [
      String(waitMs),
    ])
    const [error] = await tryCatch(() => {
      return coordinator.query('SELECT pg_catalog.pg_advisory_lock(1885434979, 1751277947)')
    })
    if (error) {
      throw 'code' in error && error.code === '55P03' ? consumerBusy() : postgresUnavailable()
    }
    try {
      lost.signal.throwIfAborted()
      return await operation()
    } finally {
      await coordinator.query('SELECT pg_catalog.pg_advisory_unlock(1885434979, 1751277947)')
    }
  }

  function run<T>(operation: (database: Database) => T | Promise<T>): Promise<T> {
    const current = scope.getStore()
    if (current?.active) {
      lost.signal.throwIfAborted()

      return Promise.resolve(operation(current.db))
    }

    const pending = settled.then(async () => {
      lost.signal.throwIfAborted()
      if (closing) {
        throw postgresUnavailable()
      }

      if (!shared) {
        return operation(db)
      }
      // Preserve the ordering of permission checks, provider handoff and writes across runtimes.
      // Session locking keeps independent commits (including failed-attempt counters) intact.
      await db.execute(sql`SELECT pg_catalog.pg_advisory_lock(1885434979, 1751277946)`)
      try {
        return await operation(db)
      } finally {
        await db.execute(sql`SELECT pg_catalog.pg_advisory_unlock(1885434979, 1751277946)`)
      }
    })
    settled = pending.then(
      () => {},
      () => {},
    )

    return pending
  }

  function transaction<T>(operation: (database: Database) => Promise<T>): Promise<T> {
    return run((database) => {
      if (scope.getStore()?.active) {
        return operation(database)
      }

      return database.transaction(async (tx) => {
        const current = { db: tx, active: true }
        try {
          return await scope.run(current, () => operation(tx))
        } finally {
          current.active = false
        }
      })
    })
  }

  function requireTransaction() {
    const current = scope.getStore()
    if (!current?.active) {
      throw new Error('The PostgreSQL operation requires a transaction.')
    }
    lost.signal.throwIfAborted()

    return current.db
  }

  const current = () => {
    const active = scope.getStore()

    return active?.active ? active.db : db
  }

  return {
    db,
    current,
    run,
    coordinate,
    transaction,
    requireTransaction,
    ownershipLost: lost.signal,
    close,
  }
}

function postgresUnavailable() {
  return new OperationError(
    'POSTGRES_UNAVAILABLE',
    'Could not use the PostgreSQL installation database. Check its availability and configured database URL.',
  )
}

export type PostgresDatabase = Awaited<ReturnType<typeof openPostgresDatabase>>
