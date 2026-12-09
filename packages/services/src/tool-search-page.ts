import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { OperationError, tryCatch } from '@patchbay/utils'
import { z } from 'zod'

export async function toolSearchPage<T>(
  items: T[],
  args: { limit: number; cursor?: string | undefined },
  binding: string,
  key: Buffer,
  installationId: string,
  purpose: 'search' | 'skills-catalog' = 'search',
) {
  const invalid = () => new Error('Invalid search cursor.')
  const revision = createHash('sha256').update(binding).digest('hex')
  const cursorKey = createHmac('sha256', key)
    .update(`patchbay-${purpose}-v1:${installationId}`)
    .digest()
  const sign = (payload: string) => {
    return createHmac('sha256', cursorKey).update(payload).digest('base64url')
  }
  let offset = 0
  const continuation = args.cursor
  if (continuation !== undefined && (continuation !== '' || purpose === 'skills-catalog')) {
    const [error, nextOffset] = await tryCatch(() => {
      if (continuation.length > 4096) {
        throw invalid()
      }

      const [payload, signature, extra] = continuation.split('.')

      if (
        !payload ||
        !signature ||
        extra !== undefined ||
        Buffer.byteLength(signature) !== 43 ||
        !timingSafeEqual(Buffer.from(signature), Buffer.from(sign(payload)))
      ) {
        throw invalid()
      }

      const cursor = z
        .strictObject({
          revision: z.string(),
          offset: z.number().int().positive(),
        })
        .parse(JSON.parse(Buffer.from(payload, 'base64url').toString()))

      if (cursor.revision !== revision || cursor.offset >= items.length) {
        throw invalid()
      }

      return cursor.offset
    })
    if (error) {
      throw purpose === 'skills-catalog'
        ? new OperationError(
            'SKILL_CATALOG_CHANGED',
            'The skill catalog changed or its cursor is invalid. Restart the list.',
          )
        : new OperationError(
            'SEARCH_CHANGED',
            'Search changed or the cursor is unavailable. Restart the search.',
          )
    }
    offset = nextOffset
  }
  const next = offset + args.limit
  const payload = Buffer.from(JSON.stringify({ revision, offset: next })).toString('base64url')
  return {
    items: items.slice(offset, next),
    ...(next < items.length ? { nextCursor: `${payload}.${sign(payload)}` } : {}),
  }
}
