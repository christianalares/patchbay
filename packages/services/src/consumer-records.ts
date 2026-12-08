import { OperationError } from '@patchbay/utils'
import { z } from 'zod'
import type { consumerSecrets } from './consumer-secrets.js'
import type { consumerRecord } from './postgres-schema.js'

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
