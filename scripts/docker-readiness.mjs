import { get } from 'node:http'

const port = Number(process.env.PATCHBAY_PORT)
const origin = URL.parse(process.env.PATCHBAY_ORIGIN ?? `http://localhost:${port}`)

if (!origin || !Number.isInteger(port) || port < 1 || port > 65535) {
  process.exit(1)
}

get(
  { host: '127.0.0.1', port, path: '/health/ready', headers: { Host: origin.host } },
  (response) => {
    response.resume()
    process.exitCode = response.statusCode === 200 ? 0 : 1
  },
).on('error', () => {
  process.exitCode = 1
})
