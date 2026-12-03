import { createHmac, randomUUID } from 'node:crypto'
import type { botTokenCreateSchema } from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'

export const botTokenPrefix = 'pb_bot_'
const tokenSecretPattern = /^[A-Za-z0-9_-]{43}$/
const dayMs = 86_400_000

export function botTokenCredentials(key: Buffer, authorityEpoch: string) {
  const digestKey = createHmac('sha256', key)
    .update(`patchbay-bot-token-v1:${authorityEpoch}`)
    .digest()
  const valueKey = createHmac('sha256', key)
    .update(`patchbay-bot-token-value-v1:${authorityEpoch}`)
    .digest()

  function digest(token: string) {
    return createHmac('sha256', digestKey).update(token).digest('hex')
  }

  function value(botId: string, tokenId: string) {
    return (
      botTokenPrefix +
      createHmac('sha256', valueKey).update(`${botId}:${tokenId}`).digest('base64url')
    )
  }

  return {
    issue(botId: string, name: string, lifetime: typeof botTokenCreateSchema._output.lifetime) {
      const id = randomUUID()
      const secret = value(botId, id)
      const createdAt = Date.now()

      return {
        id,
        botId,
        authorityEpoch,
        name,
        digest: digest(secret),
        suffix: secret.slice(-4),
        createdAt,
        expiresAt: lifetime === 'never' ? null : createdAt + Number(lifetime) * dayMs,
      }
    },
    reveal(botId: string, tokenId: string, savedDigest: string | undefined) {
      const secret = value(botId, tokenId)
      if (digest(secret) !== savedDigest) {
        throw new OperationError('BOT_TOKEN_UNAVAILABLE', 'This Bot token is no longer available.')
      }

      return { secret }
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
