import { generateKeyPairSync, randomBytes } from 'node:crypto'
import { type Adapter, type AdapterPayload, errors } from 'oidc-provider'
import { z } from 'zod'
import type { ConsumerProtocolProfile, ConsumerProtocolService } from './consumer-profile.js'

const payloadSchema = z.record(z.string(), z.unknown())
const keySchema = z.object({
  keys: z.array(z.record(z.string(), z.unknown())),
  cookies: z.array(z.string()),
})
export async function consumerProtocolStore(
  service: ConsumerProtocolService,
  issuer: string,
  profile: ConsumerProtocolProfile,
  onBinding: (id: string, expiry: number | undefined) => void,
) {
  const records = service.records
  const storedKeys = await records.get('Keys', issuer)
  async function createKeys() {
    for (const model of ['Client', 'Grant', 'Session', 'BrowserBundle']) {
      if ((await records.list(model)).length) {
        throw new Error(
          'Consumer protocol keys are missing. Restore the installation state before serving.',
        )
      }
    }
    const privateKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({
      format: 'jwk',
    })
    const value = {
      keys: [{ ...privateKey, kid: randomBytes(16).toString('hex'), alg: 'RS256', use: 'sig' }],
      cookies: [randomBytes(32).toString('base64url')],
    }
    await records.set('Keys', issuer, value)

    return value
  }
  const keys = storedKeys ? keySchema.parse(storedKeys) : await createKeys()

  async function binding(id: string) {
    const current = await service.binding(id)
    onBinding(id, current?.expiresAt)

    return !!current
  }

  async function usable(model: string, id: string, value: AdapterPayload | undefined) {
    if (!value) {
      return undefined
    }

    if (
      model === 'Interaction' &&
      profile.kind === 'group' &&
      (typeof value.patchbayAccountId !== 'string' ||
        !(await profile.accountAvailable(value.patchbayAccountId)))
    ) {
      return undefined
    }

    const grantId = model === 'Grant' ? id : value.grantId

    if (grantId && !(await binding(grantId))) {
      return undefined
    }

    if (['AccessToken', 'RefreshToken', 'AuthorizationCode'].includes(model) && !grantId) {
      return undefined
    }

    if (value.accountId && !(await profile.accountAvailable(value.accountId))) {
      return undefined
    }

    return value
  }

  return {
    keys,
    binding,
    adapter: (model: string): Adapter => {
      return {
        async upsert(id, payload, expiresIn) {
          if (model !== 'Grant' && payload.grantId && !(await binding(payload.grantId))) {
            throw new errors.InvalidGrant('Authorization is no longer available')
          }

          if (model === 'Interaction' && profile.kind === 'group') {
            const params = z.object({ resource: z.string() }).safeParse(payload.params)
            const accountId = profile.groupAccountForResource(
              params.success ? params.data.resource : undefined,
            )
            const existing = await records.get(model, id)

            if (!accountId || (existing && existing.patchbayAccountId !== accountId)) {
              throw new errors.InvalidGrant('Enrollment is no longer available')
            }

            await records.set(model, id, { ...payload, patchbayAccountId: accountId }, expiresIn)
          } else if (model === 'Client') {
            await service.pruneRegistrations()
            const active = await service.activeClientIds()
            const clients = await records.list('Client')

            if (
              clients.filter(
                (client) => typeof client.client_id === 'string' && !active.has(client.client_id),
              ).length >= 1000
            ) {
              throw Object.assign(
                new errors.TemporarilyUnavailable(
                  'Registration capacity reached. Ask the Owner to remove unused registrations.',
                ),
                { status: 503, statusCode: 503 },
              )
            }

            await records.set(model, id, {
              ...payload,
              patchbayCreatedAt: Date.now(),
            })
          } else {
            await records.set(model, id, payload, expiresIn)
          }
        },
        async find(id) {
          if (model === 'Client') {
            await service.pruneRegistrations()
          }
          const value = await records.get(model, id)

          return usable(model, id, value ? payloadSchema.parse(value) : undefined)
        },
        async findByUid(uid) {
          const value = await records.byUid(model, uid)

          return value
            ? usable(model, String(value.jti ?? ''), payloadSchema.parse(value))
            : undefined
        },
        async findByUserCode() {
          return undefined
        },
        async consume(id) {
          await records.consume(model, id)
        },
        async destroy(id) {
          if (model === 'Grant') {
            await service.revoke(id)
          } else {
            await records.remove(model, id)
          }
        },
        async revokeByGrantId(id) {
          await service.revoke(id)
        },
      }
    },
  }
}
