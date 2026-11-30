import { execFile } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { availableLoopbackPort, installationEnvironment } from './installation.js'

const run = promisify(execFile)

export const postgresBin = process.env.PATCHBAY_TEST_POSTGRES_BIN

export async function createPostgresDatabase() {
  if (!postgresBin) {
    throw new Error('Set PATCHBAY_TEST_POSTGRES_BIN to the PostgreSQL bin directory.')
  }
  const bin = postgresBin

  const directory = await mkdtemp(join(tmpdir(), 'patchbay-pg-'))
  const data = join(directory, 'data')
  const port = await availableLoopbackPort()
  const env = installationEnvironment()

  for (const name of Object.keys(env)) {
    if (name.startsWith('PG')) {
      delete env[name]
    }
  }

  function command(name: string, args: string[]) {
    return run(join(bin, name), args, { env, timeout: 15_000 })
  }

  try {
    await command('initdb', ['-D', data, '-A', 'trust', '-U', 'patchbay_fixture', '--no-locale'])
    await command('pg_ctl', [
      '-D',
      data,
      '-l',
      join(directory, 'postgres.log'),
      '-w',
      'start',
      '-o',
      `-h 127.0.0.1 -p ${port} -k ''`,
    ])
  } catch (error) {
    try {
      await command('pg_ctl', ['-D', data, '-m', 'immediate', '-w', 'stop'])
    } catch {
      // PostgreSQL might have exited before creating its PID file.
    }
    await rm(directory, { recursive: true, force: true })
    throw error
  }

  const url = `postgresql://patchbay_fixture@127.0.0.1:${port}/postgres`
  let running = true
  async function stop() {
    if (running) {
      await command('pg_ctl', ['-D', data, '-m', 'immediate', '-w', 'stop'])
      running = false
    }
  }

  return {
    url,
    stop,
    async execute(sql: string) {
      await command('psql', ['-X', '-v', 'ON_ERROR_STOP=1', url, '-c', sql])
    },
    async dispose() {
      await stop()
      await rm(directory, { recursive: true, force: true })
    },
  }
}
