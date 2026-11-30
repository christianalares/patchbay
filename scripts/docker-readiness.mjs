import { get } from 'node:http'

const port = process.env.PATCHBAY_PORT
const origin = new URL(process.env.PATCHBAY_ORIGIN ?? `http://localhost:${port}`)

get(
  { host: '127.0.0.1', port, path: '/health/ready', headers: { Host: origin.host } },
  (response) => {
    response.resume()
    process.exitCode = response.statusCode === 200 ? 0 : 1
  },
).on('error', () => {
  process.exitCode = 1
})
