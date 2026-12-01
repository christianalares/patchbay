import { AsyncLocalStorage } from 'node:async_hooks'
import { OperationError, tryCatch } from '@patchbay/utils'
import { sql } from 'drizzle-orm'
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { Client } from 'pg'

type Database = NodePgDatabase

export async function openPostgresDatabase(connectionString: string, offlineSignal?: AbortSignal) {
  offlineSignal?.throwIfAborted()
  const client = new Client({
    connectionString,
    connectionTimeoutMillis: 5_000,
    keepAlive: true,
  })
  const lost = new AbortController()
  let closing = false
  const loseOwnership = () => {
    if (!closing) {
      lost.abort(postgresUnavailable())
    }
  }
  client.on('error', loseOwnership)
  client.on('end', loseOwnership)

  let closed: Promise<void> | undefined
  const abort = () => {
    lost.abort(postgresUnavailable())
    void close()
  }
  offlineSignal?.addEventListener('abort', abort, { once: true })

  function close() {
    closing = true
    offlineSignal?.removeEventListener('abort', abort)
    closed ??= client.end()
    return closed
  }

  const db = drizzle(client)
  const [error, acquired] = await tryCatch(async () => {
    await client.connect()
    await db.execute(sql`SET search_path TO public`)
    await db.execute(sql`SET synchronous_commit TO on`)
    if (offlineSignal) {
      await db.execute(sql`SET statement_timeout TO '60s'`)
      await db.execute(sql`SET lock_timeout TO '5s'`)
      await db.execute(sql`SET time zone 'UTC'`)
    }
    // The two int32 values encode "patchbay". The locking session runs every query.
    const result = await db.execute<{ acquired: boolean }>(
      sql`SELECT pg_catalog.pg_try_advisory_lock(1885434979, 1751277945) AS acquired`,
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

      return operation(db)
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

  return { db, current, run, transaction, requireTransaction, ownershipLost: lost.signal, close }
}

function postgresUnavailable() {
  return new OperationError(
    'POSTGRES_UNAVAILABLE',
    'Could not use the PostgreSQL installation database. Check its availability and PATCHBAY_DATABASE_URL.',
  )
}

export type PostgresDatabase = Awaited<ReturnType<typeof openPostgresDatabase>>
