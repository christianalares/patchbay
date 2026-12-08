import dns from 'node:dns/promises'
import { EventEmitter } from 'node:events'
import https from 'node:https'
import { syncBuiltinESMExports } from 'node:module'
import { Readable } from 'node:stream'

const origin = 'https://thesvg.org'
const lookup = dns.lookup
const request = https.request
const manifest = {
  icons: [
    { slug: 'claude', title: 'Claude', aliases: [], variants: ['default'] },
    { slug: 'claude-ai', title: 'Claude AI', aliases: [], variants: ['default'] },
    { slug: 'linear', title: 'Linear', aliases: [], variants: ['default'] },
    { slug: 'openai', title: 'OpenAI', aliases: [], variants: ['default'] },
    { slug: 'raycast', title: 'Raycast', aliases: [], variants: ['default'] },
  ],
}

dns.lookup = (hostname, options) => {
  if (hostname === new URL(origin).hostname) {
    return Promise.resolve([{ address: '93.184.216.34', family: 4 }])
  }

  return lookup(hostname, options)
}

https.request = (url, options, callback) => {
  if (!(url instanceof URL) || url.origin !== origin) {
    return request(url, options, callback)
  }

  // Claude is listed in the manifest but unavailable from the image endpoint.
  const slug = /^\/icons\/(claude-ai|linear|openai|raycast)\/default\.svg$/.exec(url.pathname)?.[1]
  const body =
    url.pathname === '/api/registry.json'
      ? JSON.stringify(manifest)
      : slug
        ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" data-logo="${slug}"><path d="M2 2h12v12H2z"/></svg>`
        : null
  const outgoing = new EventEmitter()
  outgoing.end = () => {
    const incoming = Readable.from(body ? [Buffer.from(body)] : [])
    incoming.statusCode = body ? 200 : 404
    incoming.headers = {}
    queueMicrotask(() => callback(incoming))
  }

  return outgoing
}

syncBuiltinESMExports()
