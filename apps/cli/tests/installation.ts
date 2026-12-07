import { type ChildProcess, execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { installationStatusSchema } from '@patchbay/contracts'
import { tryCatch } from '@patchbay/utils'
import { test as base, expect } from '@playwright/test'
import Database from 'better-sqlite3'

export const installationCliPath =
  process.env.PATCHBAY_TEST_CLI ?? fileURLToPath(new URL('../dist/main.js', import.meta.url))

export const testCommandTimeoutMs = Number(process.env.PATCHBAY_TEST_COMMAND_TIMEOUT_MS ?? 5_000)
if (
  !Number.isInteger(testCommandTimeoutMs) ||
  testCommandTimeoutMs < 5_000 ||
  testCommandTimeoutMs > 30_000
) {
  throw new Error(
    'PATCHBAY_TEST_COMMAND_TIMEOUT_MS must be an integer from 5000 to 30000 milliseconds',
  )
}

export const test = base.extend<{
  installation: Awaited<ReturnType<typeof createInstallation>>
}>({
  // Playwright requires an object pattern to declare fixture dependencies.
  // biome-ignore lint/correctness/noEmptyPattern: this fixture has no dependencies
  installation: async ({}, use) => {
    const installation = await createInstallation()

    try {
      await use(installation)
    } finally {
      await installation.dispose()
    }
  },
})

export async function availableLoopbackPort() {
  const socket = createServer()
  socket.listen(0, '127.0.0.1')
  await once(socket, 'listening')
  const address = socket.address()

  if (!address || typeof address === 'string') {
    throw new Error('Expected a TCP address')
  }

  const port = address.port
  socket.close()
  await once(socket, 'close')

  return port
}

export function installationEnvironment(environment: Record<string, string> = {}) {
  const env = { ...process.env }
  for (const name of [
    'DATABASE_URL',
    'AUTH_SECRET',
    'ALLOW_SIGNUP',
    'SIGNUPS_ENABLED',
    'GITHUB_CLIENT_ID',
    'GITHUB_CLIENT_SECRET',
  ]) {
    delete env[name]
  }
  delete env.FORCE_COLOR
  delete env.NO_COLOR

  for (const name of Object.keys(env)) {
    if (name.startsWith('PATCHBAY_')) {
      delete env[name]
    }
  }

  return { ...env, ...environment }
}

export async function createInstallation(defaultEnvironment: Record<string, string> = {}) {
  const temporary = await mkdtemp(join(tmpdir(), 'patchbay-test-'))
  const directory = await realpath(temporary)
  const dataDir = join(directory, 'state')
  const port = await availableLoopbackPort()
  const url = `http://127.0.0.1:${port}`
  const processes: ChildProcess[] = []
  let clockOffset = 0
  let frozenTime: number | undefined
  let clockEnabled = false
  const clockPath = join(directory, 'operator-clock.mjs')
  const offsetPath = join(directory, 'operator-clock-offset')

  function launch(
    args: string[],
    limitFileWrites: boolean | number = false,
    input?: string,
    environment: Record<string, string> = {},
    launcher?: string,
  ) {
    const env = installationEnvironment({ ...defaultEnvironment, ...environment })

    if (launcher && env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET) {
      // Retained release binaries must receive the fixture's credentials in their own format.
      env.PATCHBAY_GITHUB_CLIENT_ID = env.GITHUB_CLIENT_ID
      env.PATCHBAY_GITHUB_CLIENT_SECRET = env.GITHUB_CLIENT_SECRET
    }
    if (clockEnabled) {
      env.NODE_OPTIONS = `${env.NODE_OPTIONS ?? ''} --import ${clockPath}`
    }
    const command = limitFileWrites ? '/bin/sh' : (launcher ?? process.execPath)
    const commandArgs = limitFileWrites
      ? [
          '-c',
          `ulimit -f ${typeof limitFileWrites === 'number' ? limitFileWrites : 1}; exec "$@"`,
          'patchbay-write-fault',
          process.execPath,
          installationCliPath,
          ...args,
        ]
      : launcher
        ? args
        : [installationCliPath, ...args]
    const child = spawn(command, commandArgs, {
      cwd: directory,
      env,
      detached: true,
      stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    })
    processes.push(child)
    if (input !== undefined) {
      child.stdin?.end(input)
    }
    let stdout = ''
    let stderr = ''
    child.stdout?.on('data', (data) => {
      stdout += data
    })
    child.stderr?.on('data', (data) => {
      stderr += data
    })
    const exited = once(child, 'close')

    return {
      child,
      output() {
        return { stdout, stderr }
      },
      async result() {
        let observationDeadlineExpired = false
        const timeout = setTimeout(() => {
          observationDeadlineExpired = true
          child.kill('SIGTERM')
        }, testCommandTimeoutMs)

        try {
          const [code, signal] = await exited

          if (observationDeadlineExpired) {
            throw new Error(
              `Test CLI observation deadline expired after ${testCommandTimeoutMs}ms (exitCode=${code ?? 'null'}, signal=${signal ?? 'none'})`,
            )
          }

          return { code, signal, stdout, stderr }
        } finally {
          clearTimeout(timeout)
        }
      },
      async stop(signal: NodeJS.Signals = 'SIGTERM') {
        if (child.exitCode === null && child.signalCode === null) {
          if (signal === 'SIGKILL' && child.pid) {
            process.kill(-child.pid, signal)
          } else {
            child.kill(signal)
          }
        }

        return exited
      },
      async ready(probe = () => fetch(`${url}/health/ready`)) {
        const [readinessError] = await tryCatch(() => {
          return expect
            .poll(
              async () => {
                if (child.exitCode !== null || child.signalCode !== null) {
                  throw new Error('Server process exited before readiness')
                }

                const [error, response] = await tryCatch(probe)

                if (error) {
                  return 0
                }

                return response.status
              },
              { timeout: testCommandTimeoutMs },
            )
            .toBe(200)
        })

        if (readinessError) {
          const safeStderr =
            input === undefined ? stderr : '[stderr omitted for a command with private input]'

          throw new Error(
            `Server readiness observation failed (budget=${testCommandTimeoutMs}ms, exitCode=${child.exitCode ?? 'null'}, signal=${child.signalCode ?? 'none'}): ${safeStderr}`,
            { cause: readinessError },
          )
        }
      },
    }
  }

  return {
    directory,
    dataDir,
    port,
    url,
    launch,
    setupOwner(identifier: string, password: string, launcher?: string) {
      return launch(
        [
          'owner',
          'setup',
          '--data-dir',
          dataDir,
          '--identifier',
          identifier,
          '--password-stdin',
          '--json',
        ],
        false,
        password,
        {},
        launcher,
      ).result()
    },
    async bootstrapOwner(name: string) {
      const output = join(directory, name)
      const result = await launch([
        'owner',
        'bootstrap',
        '--data-dir',
        dataDir,
        '--output',
        output,
        '--json',
      ]).result()
      expect(result.code).toBe(0)
      const contents = await readFile(output, 'utf8')

      return { code: contents.trim(), output, result }
    },
    async advanceClock(milliseconds: number) {
      clockOffset += milliseconds
      if (frozenTime !== undefined) {
        frozenTime += milliseconds
      }
      await writeFile(
        `${offsetPath}.next`,
        frozenTime === undefined ? String(clockOffset) : `at:${frozenTime}`,
      )
      await rename(`${offsetPath}.next`, offsetPath)
      if (!clockEnabled) {
        await writeFile(
          clockPath,
          `import { readFileSync } from "node:fs";
const NativeDate = Date;
function now() { const value = readFileSync(${JSON.stringify(offsetPath)}, "utf8"); return value.startsWith("at:") ? Number(value.slice(3)) : NativeDate.now() + Number(value); }
globalThis.Date = class extends NativeDate {
  constructor(...args) { if (args.length === 0) { super(now()); } else { super(...args); } }
  static now() { return now(); }
};`,
        )
        clockEnabled = true
      }
    },
    async freezeClock(timestamp: number) {
      frozenTime = timestamp
      await this.advanceClock(0)
    },
    async prepareWriteFault() {
      await mkdir(dataDir, { mode: 0o700 })
      const lockPath = join(dataDir, 'installation-lock.sqlite')
      await writeFile(lockPath, '', { mode: 0o600 })
      const lockDatabase = new Database(lockPath)
      lockDatabase.exec('CREATE TABLE lock_file (id INTEGER)')
      lockDatabase.close()
    },
    async startupWriteLimit(extra: string[] = [], postStartupBytes?: number) {
      // Shells disagree on ulimit -f units. Observe one unit as an actual byte
      // limit in an isolated Node process; never print the full diagnostic report.
      const unitProbe = await promisify(execFile)(
        '/bin/sh',
        [
          '-c',
          'ulimit -f 1; exec "$@"',
          'patchbay-limit-unit',
          process.execPath,
          '--report-exclude-env',
          '--report-exclude-network',
          '-e',
          'process.stdout.write(String(process.report.getReport().userLimits.file_size_blocks.soft))',
        ],
        { timeout: 5_000 },
      )
      const unitBytes = Number(unitProbe.stdout.trim())

      if (!Number.isSafeInteger(unitBytes) || unitBytes <= 0) {
        throw new Error("Could not observe the shell's file-size limit unit")
      }

      const calibration = this.serve(extra)
      try {
        await calibration.ready()
        const wal = await stat(join(dataDir, 'patchbay.sqlite-wal'))

        if (wal.size === 0) {
          throw new Error('Expected startup writes before calibrating the storage fault')
        }
        // Allow startup and preliminary commits. A fixed allowance keeps a
        // particular fault independent of catalog growth at startup; other
        // callers retain one startup-sized span. Require the target write to fail.
        return Math.ceil((wal.size + (postStartupBytes ?? wal.size)) / unitBytes)
      } finally {
        await calibration.stop()
      }
    },
    serve(extra: string[] = [], limitFileWrites: boolean | number = false, launcher?: string) {
      return launch(
        ['serve', '--data-dir', dataDir, '--port', String(port), ...extra],
        limitFileWrites,
        undefined,
        {},
        launcher,
      )
    },
    async status() {
      const response = await fetch(`${url}/api/installation/status`)
      expect(response.status).toBe(200)
      const body: unknown = await response.json()

      return installationStatusSchema.parse(body)
    },
    async dispose() {
      for (const child of processes) {
        if (child.exitCode === null && child.signalCode === null) {
          const exited = once(child, 'close')
          child.kill('SIGTERM')
          await exited
        }
      }

      await rm(directory, { recursive: true, force: true })
    },
  }
}

export { expect }
