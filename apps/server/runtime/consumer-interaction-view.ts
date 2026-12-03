import { createHash } from 'node:crypto'
import type { consumerInteractionSchema } from '@patchbay/contracts'
import type { z } from 'zod'
import { consumerContentSecurityPolicy } from './consumer-profile.js'
import { themeScript } from './theme-script.js'

const themeScriptHash = createHash('sha256').update(themeScript).digest('base64')
export const consumerInteractionContentSecurityPolicy = consumerContentSecurityPolicy.replace(
  "script-src 'self'",
  `script-src 'self' 'sha256-${themeScriptHash}'`,
)

export function consumerInteractionDocument(boot: z.input<typeof consumerInteractionSchema>) {
  const serialized = JSON.stringify(boot).replace(/</g, '\\u003c')

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Authorize a client · Patchbay</title><script>${themeScript}</script><link rel="stylesheet" href="/assets/consumer.css"></head><body><div id="consumer-root"></div><script type="application/json" id="consumer-data">${serialized}</script><script type="module" src="/assets/consumer.js"></script></body></html>`
}
