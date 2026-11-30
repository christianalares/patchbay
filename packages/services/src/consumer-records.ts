import { OperationError } from '@patchbay/utils'
import { and, eq, gt, isNull, lt, or } from 'drizzle-orm'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { z } from 'zod'
import type { BackupFence } from './backup-fence.js'
import type { consumerSecrets } from './consumer-secrets.js'
import { consumerRecord } from './schema.js'

const object = z.record(z.string(), z.unknown())
export function consumerRecordCodec(
  secrets: ReturnType<typeof consumerSecrets>,
  namespace: () => string,
) {
  const lookup = (model: string, id: string) => secrets.index(`model:${namespace()}:${model}`, id)
  function read(
    saved: typeof consumerRecord.$inferSelect | undefined,
  ): Record<string, unknown> | undefined {
    if (!saved || (saved.expiresAt !== null && saved.expiresAt <= Date.now())) {
      return undefined
    }

    const payload = object.parse(secrets.open(`model:${saved.model}`, saved.id, saved.payload))

    return {
      ...payload,
      ...(saved.consumedAt === null ? {} : { consumed: saved.consumedAt }),
    }
  }

  function encode(
    model: string,
    key: string,
    payload: Record<string, unknown>,
    seconds: number | undefined,
    consumedAt: number | null,
  ) {
    return {
      id: key,
      model: `${namespace()}:${model}`,
      payload: secrets.seal(`model:${namespace()}:${model}`, key, payload),
      expiresAt: seconds === undefined ? null : Date.now() + seconds * 1000,
      consumedAt: consumedAt,
      grantId:
        typeof payload.grantId === 'string'
          ? secrets.index(`grant:${namespace()}`, payload.grantId)
          : null,
      uid:
        typeof payload.uid === 'string'
          ? secrets.index(`uid:${namespace()}:${model}`, payload.uid)
          : null,
    }
  }

  return {
    lookup,
    read,
    encode,
    model: (model: string) => `${namespace()}:${model}`,
    uid: (model: string, uid: string) => secrets.index(`uid:${namespace()}:${model}`, uid),
    grant: (grantId: string) => secrets.index(`grant:${namespace()}`, grantId),
  }
}

export function consumerRecords(
  db: BetterSQLite3Database,
  secrets: ReturnType<typeof consumerSecrets>,
  namespace: () => string,
  work: Pick<BackupFence, 'assertWritable'>,
) {
  const { lookup, read, encode } = consumerRecordCodec(secrets, namespace)

  return {
    get(model: string, id: string) {
      return read(
        db
          .select()
          .from(consumerRecord)
          .where(eq(consumerRecord.id, lookup(model, id)))
          .get(),
      )
    },
    byUid(model: string, uid: string) {
      return read(
        db
          .select()
          .from(consumerRecord)
          .where(
            and(
              eq(consumerRecord.model, `${namespace()}:${model}`),
              eq(consumerRecord.uid, secrets.index(`uid:${namespace()}:${model}`, uid)),
            ),
          )
          .get(),
      )
    },
    set(model: string, id: string, payload: Record<string, unknown>, seconds?: number) {
      work.assertWritable()
      db.delete(consumerRecord).where(lt(consumerRecord.expiresAt, Date.now())).run()
      const key = lookup(model, id)
      const saved = db.select().from(consumerRecord).where(eq(consumerRecord.id, key)).get()
      const data = encode(model, key, payload, seconds, saved?.consumedAt ?? null)
      db.insert(consumerRecord)
        .values(data)
        .onConflictDoUpdate({ target: consumerRecord.id, set: data })
        .run()
    },
    consume(model: string, id: string) {
      work.assertWritable()
      const result = db
        .update(consumerRecord)
        .set({ consumedAt: Math.floor(Date.now() / 1000) })
        .where(
          and(
            eq(consumerRecord.id, lookup(model, id)),
            isNull(consumerRecord.consumedAt),
            gt(consumerRecord.expiresAt, Date.now()),
          ),
        )
        .run()

      if (result.changes !== 1) {
        throw new OperationError(
          'CONSUMER_ALREADY_CONSUMED',
          'This credential is no longer usable. Enroll the client again.',
        )
      }
    },
    remove(model: string, id: string) {
      work.assertWritable()
      db.delete(consumerRecord)
        .where(eq(consumerRecord.id, lookup(model, id)))
        .run()
    },
    revoke(grantId: string) {
      work.assertWritable()
      db.delete(consumerRecord)
        .where(
          and(
            eq(consumerRecord.grantId, secrets.index(`grant:${namespace()}`, grantId)),
            or(isNull(consumerRecord.consumedAt), lt(consumerRecord.expiresAt, Date.now())),
          ),
        )
        .run()
    },
    list(model: string) {
      return db
        .select()
        .from(consumerRecord)
        .where(eq(consumerRecord.model, `${namespace()}:${model}`))
        .all()
        .map(read)
        .filter((value) => value !== undefined)
    },
  }
}

export function pruneClientRegistrations(
  store: ReturnType<typeof consumerRecords>,
  references: ReadonlyArray<{
    id: string
    clientId: string
    expiresAt: number
    revokedAt: number | null
  }>,
  activeBinding: (id: string) => boolean,
) {
  for (const id of expiredClientRegistrations(store.list('Client'), references, (reference) =>
    activeBinding(reference.id),
  )) {
    store.remove('Client', id)
  }
}

export function expiredClientRegistrations<
  R extends {
    clientId: string
    expiresAt: number
    revokedAt: number | null
  },
>(
  clients: Record<string, unknown>[],
  references: readonly R[],
  activeBinding: (reference: R) => boolean,
) {
  const expired: string[] = []
  const active = new Set<string>()
  const ended = new Map<string, number>()
  for (const reference of references) {
    if (activeBinding(reference)) {
      active.add(reference.clientId)
    } else {
      const endedAt = Math.min(reference.expiresAt, reference.revokedAt ?? reference.expiresAt)
      ended.set(reference.clientId, Math.max(ended.get(reference.clientId) ?? 0, endedAt))
    }
  }
  for (const client of clients) {
    if (typeof client.client_id !== 'string' || typeof client.patchbayCreatedAt !== 'number') {
      throw new OperationError(
        'CONSUMER_STORAGE_UNAVAILABLE',
        'Consumer registration state is incomplete. Restore matching installation state.',
      )
    }

    const unreferencedAt = Math.max(client.patchbayCreatedAt, ended.get(client.client_id) ?? 0)
    if (!active.has(client.client_id) && unreferencedAt + 30 * 86400_000 <= Date.now()) {
      expired.push(client.client_id)
    }
  }
  return expired
}
