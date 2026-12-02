import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import type { botTokenCreateSchema } from '@patchbay/contracts'

export const botTokenPrefix = 'pb_bot_'
const tokenSecretPattern = /^[A-Za-z0-9_-]{43}$/
const dayMs = 86_400_000

export function botTokenCredentials(key: Buffer, authorityEpoch: string) {
  const digestKey = createHmac('sha256', key)
    .update(`patchbay-bot-token-v1:${authorityEpoch}`)
    .digest()

  function digest(token: string) {
    return createHmac('sha256', digestKey).update(token).digest('hex')
  }

  return {
    issue(botId: string, name: string, lifetime: typeof botTokenCreateSchema._output.lifetime) {
      const secret = botTokenPrefix + randomBytes(32).toString('base64url')
      const createdAt = Date.now()
      const record = {
        id: randomUUID(),
        botId,
        authorityEpoch,
        name,
        digest: digest(secret),
        createdAt,
        expiresAt: lifetime === 'never' ? null : createdAt + Number(lifetime) * dayMs,
      }

      return { secret, record }
    },
    lookup(token: string) {
      if (
        token.startsWith(botTokenPrefix) &&
        tokenSecretPattern.test(token.slice(botTokenPrefix.length))
      ) {
        return digest(token)
      }

      return undefined
    },
  }
}
