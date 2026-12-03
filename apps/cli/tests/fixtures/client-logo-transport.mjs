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
    { slug: 'linear', title: 'Linear', aliases: [], variants: ['default'] },
    { slug: 'raycast', title: 'Raycast', aliases: [], variants: ['default'] },
  ],
}
const icon =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M2 2h12v12H2z"/></svg>'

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

  const body =
    url.pathname === '/api/registry.json'
      ? JSON.stringify(manifest)
      : /^\/icons\/(linear|raycast)\/default\.svg$/.test(url.pathname)
        ? icon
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
