import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import {
  availableLoopbackPort,
  createInstallation,
  installationCliPath,
  installationEnvironment,
  postgresTestStorage,
  test,
} from './installation.js'

const run = promisify(execFile)

export const postgresBin = process.env.PATCHBAY_TEST_POSTGRES_BIN

function postgresDriverAnchor() {
  const server = join(dirname(installationCliPath), '../../server/dist/runtime/start.js')

  return createRequire(server).resolve('@patchbay/services')
}

export async function interruptPostgresIdentityInsert(directory: string) {
  const preload = join(directory, 'interrupt-postgres-identity.mjs')
  const reached = join(directory, 'postgres-identity-insert-reached')
  await writeFile(
    preload,
    `import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const { Client } = createRequire(${JSON.stringify(postgresDriverAnchor())})('pg')
const query = Client.prototype.query
Client.prototype.query = function (statement, ...args) {
  if (statement?.text?.startsWith('insert into "installation"')) {
    writeFileSync(${JSON.stringify(reached)}, 'interrupted')
    process.kill(process.pid, 'SIGKILL')
    return
  }
  return query.call(this, statement, ...args)
}
`,
  )

  return { nodeOptions: `--import ${pathToFileURL(preload).href}`, reached }
}

export async function pausePostgresOriginRecording(directory: string) {
  const preload = join(directory, 'pause-postgres-origin.mjs')
  const reached = join(directory, 'postgres-origin-update-reached')
  const released = join(directory, 'postgres-origin-update-released')
  await writeFile(
    preload,
    `import { existsSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { setTimeout as delay } from 'node:timers/promises'
const { Client } = createRequire(${JSON.stringify(postgresDriverAnchor())})('pg')
const query = Client.prototype.query
Client.prototype.query = function (statement, ...args) {
  if (!statement?.text?.startsWith('update "installation" set "recovery_origin"')) {
    return query.call(this, statement, ...args)
  }
  writeFileSync(${JSON.stringify(reached)}, 'waiting')
  return (async () => {
    while (!existsSync(${JSON.stringify(released)})) {
      await delay(20)
    }
    return query.call(this, statement, ...args)
  })()
}
`,
  )

  return {
    nodeOptions: `--import ${pathToFileURL(preload).href}`,
    reached,
    release: () => writeFile(released, ''),
  }
}

export async function createPostgresDatabase() {
  if (!postgresBin) {
    throw new Error('Set PATCHBAY_TEST_POSTGRES_BIN to the PostgreSQL bin directory.')
  }
  const bin = postgresBin

  const port = await availableLoopbackPort()
  const directory = await mkdtemp(join(tmpdir(), 'patchbay-pg-'))
  const data = join(directory, 'data')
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

  function psql(sql: string, flags: string[] = []) {
    return command('psql', ['-X', '-v', 'ON_ERROR_STOP=1', ...flags, url, '-c', sql])
  }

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
      await psql(sql)
    },
    async query(sql: string) {
      const { stdout } = await psql(sql, ['-A', '-t'])
      return stdout.trimEnd()
    },
    async dispose() {
      await stop()
      await rm(directory, { recursive: true, force: true })
    },
  }
}

export const postgresTest = test.extend<{
  database: Awaited<ReturnType<typeof createPostgresDatabase>>
}>({
  // biome-ignore lint/correctness/noEmptyPattern: this fixture has no dependencies
  database: async ({}, use) => {
    test.skip(!postgresBin, 'Set PATCHBAY_TEST_POSTGRES_BIN.')
    const database = await createPostgresDatabase()
    try {
      await use(database)
    } finally {
      await database.dispose()
    }
  },
  installation: async ({ database }, use) => {
    const installation = await createInstallation(postgresTestStorage(database.url))
    try {
      await use(installation)
    } finally {
      await installation.dispose()
    }
  },
})
