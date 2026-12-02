import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import { createServer, request } from 'node:https'
import { isIP } from 'node:net'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { readHttpResponse } from './http.js'

export async function createTlsProxy(
  directory: string,
  backend: string,
  hostname = 'patchbay.example',
  { publicBot = false } = {},
) {
  const keyPath = join(directory, 'proxy.key')
  const certPath = join(directory, 'proxy.crt')
  await promisify(execFile)('openssl', [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-keyout',
    keyPath,
    '-out',
    certPath,
    '-days',
    '1',
    '-subj',
    `/CN=${hostname}`,
    '-addext',
    `subjectAltName=${isIP(hostname) ? 'IP' : 'DNS'}:${hostname}`,
  ])
  const [key, cert] = await Promise.all([readFile(keyPath), readFile(certPath)])
  const observations: Array<{ authorized: boolean }> = []
  let target = new URL(backend)
  const proxy = createServer(
    { key, cert, ...(publicBot ? { maxHeaderSize: 16 * 1024 } : {}) },
    (incoming, outgoing) => {
      observations.push({
        authorized: incoming.headers.authorization !== undefined,
      })
      const upstream = httpRequest(
        target,
        {
          path: incoming.url,
          method: incoming.method,
          headers: publicBot
            ? incoming.rawHeaders
            : { ...incoming.headers, 'x-forwarded-proto': 'https' },
        },
        (response) => {
          outgoing.writeHead(response.statusCode ?? 502, response.headers)
          response.pipe(outgoing)
        },
      )
      upstream.on('error', () => {
        outgoing.writeHead(502)
        outgoing.end()
      })
      incoming.pipe(upstream)
    },
  )
  if (publicBot) {
    proxy.maxHeadersCount = 0
  }
  proxy.listen(0, '127.0.0.1')
  await once(proxy, 'listening')
  const address = proxy.address()

  if (!address || typeof address === 'string') {
    throw new Error('Expected a TLS proxy address')
  }

  const origin = `https://${hostname}:${address.port}`

  return {
    observations,
    routeTo(backend: string) {
      target = new URL(backend)
    },
    origin,
    certPath,
    request(
      path: string,
      options: {
        method?: string
        headers?: Record<string, string> | string[]
        body?: string
      } = {},
    ) {
      return new Promise<Response>((resolve, reject) => {
        // Trust the fixture CA explicitly while preserving certificate/hostname verification.
        const outgoing = request(
          {
            hostname: '127.0.0.1',
            port: address.port,
            servername: hostname,
            ca: cert,
            path,
            method: options.method ?? 'GET',
            headers: Array.isArray(options.headers)
              ? options.headers
              : { Host: new URL(origin).host, ...options.headers },
          },
          (incoming) => {
            readHttpResponse(incoming).then(resolve, reject)
          },
        )
        outgoing.on('error', reject)
        outgoing.end(options.body)
      })
    },
    async close() {
      proxy.closeAllConnections()
      proxy.close()
      await once(proxy, 'close')
    },
  }
}
