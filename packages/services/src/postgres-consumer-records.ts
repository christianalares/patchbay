import { OperationError } from '@patchbay/utils'
import { and, eq, gt, isNull, lt, or } from 'drizzle-orm'
import { consumerRecordCodec } from './consumer-records.js'
import type { consumerSecrets } from './consumer-secrets.js'
import type { PostgresDatabase } from './postgres-database.js'
import { consumerRecord } from './postgres-schema.js'

export function postgresConsumerRecords(
  storage: PostgresDatabase,
  secrets: ReturnType<typeof consumerSecrets>,
  namespace: () => string,
  assertWritable: () => void,
) {
  const codec = consumerRecordCodec(secrets, namespace)

  return {
    get(model: string, id: string) {
      return storage.run(async (db) => {
        const [saved] = await db
          .select()
          .from(consumerRecord)
          .where(eq(consumerRecord.id, codec.lookup(model, id)))

        return codec.read(saved)
      })
    },
    byUid(model: string, uid: string) {
      return storage.run(async (db) => {
        const [saved] = await db
          .select()
          .from(consumerRecord)
          .where(
            and(
              eq(consumerRecord.model, codec.model(model)),
              eq(consumerRecord.uid, codec.uid(model, uid)),
            ),
          )

        return codec.read(saved)
      })
    },
    set(model: string, id: string, payload: Record<string, unknown>, seconds?: number) {
      assertWritable()

      return storage.transaction(async (db) => {
        await db.delete(consumerRecord).where(lt(consumerRecord.expiresAt, Date.now()))
        const key = codec.lookup(model, id)
        const { consumedAt: _initial, ...data } = codec.encode(model, key, payload, seconds, null)
        // Upserts must never reset a consumed code or refresh token.
        await db
          .insert(consumerRecord)
          .values(data)
          .onConflictDoUpdate({ target: consumerRecord.id, set: data })
      })
    },
    consume(model: string, id: string) {
      assertWritable()

      return storage.run(async (db) => {
        const consumed = await db
          .update(consumerRecord)
          .set({ consumedAt: Math.floor(Date.now() / 1000) })
          .where(
            and(
              eq(consumerRecord.id, codec.lookup(model, id)),
              isNull(consumerRecord.consumedAt),
              gt(consumerRecord.expiresAt, Date.now()),
            ),
          )
          .returning({ id: consumerRecord.id })
        if (consumed.length !== 1) {
          throw new OperationError(
            'CONSUMER_ALREADY_CONSUMED',
            'This credential is no longer usable. Enroll the client again.',
          )
        }
      })
    },
    remove(model: string, id: string) {
      assertWritable()

      return storage.run(async (db) => {
        await db.delete(consumerRecord).where(eq(consumerRecord.id, codec.lookup(model, id)))
      })
    },
    revoke(grantId: string) {
      assertWritable()

      return storage.run(async (db) => {
        await db
          .delete(consumerRecord)
          .where(
            and(
              eq(consumerRecord.grantId, codec.grant(grantId)),
              or(isNull(consumerRecord.consumedAt), lt(consumerRecord.expiresAt, Date.now())),
            ),
          )
      })
    },
    list(model: string) {
      return storage.run(async (db) => {
        const saved = await db
          .select()
          .from(consumerRecord)
          .where(eq(consumerRecord.model, codec.model(model)))

        return saved.map(codec.read).filter((item) => item !== undefined)
      })
    },
  }
}
