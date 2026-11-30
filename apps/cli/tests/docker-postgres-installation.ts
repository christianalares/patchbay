import { randomBytes, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getCACertificates, setDefaultCACertificates } from 'node:tls'
import { fileURLToPath } from 'node:url'
import { installationStatusSchema } from '@patchbay/contracts'
import { tryCatch } from '@patchbay/utils'
import { expect } from '@playwright/test'
import { command } from './docker-command.js'
import { clientId, clientSecret } from './fixtures/github-server.js'
import { githubBrowserFixture } from './github-fixture.js'
import { availableLoopbackPort, installationEnvironment } from './installation.js'
import { createTlsProxy } from './tls-proxy.js'

export const dataDir = '/var/lib/patchbay'
export const restoredDataDir = `${dataDir}/restored`

const rootCompose = fileURLToPath(new URL('../../../compose.yaml', import.meta.url))
const fixtureDirectory = fileURLToPath(new URL('./fixtures/', import.meta.url))
const upstreamCredential = 'docker-account-secret-canary'

export async function withDockerRelease(
  mode: 'compose' | 'external',
  image: string,
  platform: string,
  use: (release: Awaited<ReturnType<typeof dockerRelease>>) => Promise<void>,
) {
  const cleanup: Array<() => Promise<unknown>> = []
  const [failure] = await tryCatch(async () => {
    const release = await dockerRelease(mode, image, platform, cleanup)
    await use(release)
  })
  const failures = failure ? [failure] : []
  for (const close of cleanup.reverse()) {
    const [error] = await tryCatch(close)
    if (error) {
      failures.push(error)
    }
  }
  if (failures.length > 1) {
    throw new AggregateError(failures, 'Docker release verification and cleanup failures')
  }
  if (failures[0]) {
    throw failures[0]
  }
}

async function dockerRelease(
  mode: 'compose' | 'external',
  image: string,
  platform: string,
  cleanup: Array<() => Promise<unknown>>,
) {
  const name = `patchbay-pg-${randomUUID()}`
  const network = `${name}_default`
  const appVolume = `${name}-app`
  const dashboardPort = await availableLoopbackPort()
  const mcpPort = await availableLoopbackPort()
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'patchbay-release-')))
  cleanup.push(() => rm(directory, { recursive: true, force: true }))
  const mcpDirectory = join(directory, 'mcp')
  await mkdir(mcpDirectory)
  const dashboard = await createTlsProxy(
    directory,
    `http://127.0.0.1:${dashboardPort}`,
    '127.0.0.1',
  )
  cleanup.push(dashboard.close)
  const mcp = await createTlsProxy(mcpDirectory, `http://127.0.0.1:${mcpPort}`, 'localhost')
  cleanup.push(mcp.close)
  const trust = getCACertificates('default')
  const certificates = await Promise.all(
    [dashboard.certPath, mcp.certPath].map((path) => readFile(path, 'utf8')),
  )
  setDefaultCACertificates([...trust, ...certificates])
  cleanup.push(async () => setDefaultCACertificates(trust))
  const databasePassword = randomBytes(24).toString('hex')
  const githubName = `${name}-github`
  const upstreamName = `${name}-upstream`
  const databaseName = `${name}-database`
  const applicationName = `${name}-application`
  const fixtureMounts = ['github-transport.mjs', 'notion-transport.mjs'].map(
    (file) => `${join(fixtureDirectory, file)}:/fixture/${file}:ro`,
  )
  const appEnvironment = {
    PATCHBAY_ORIGIN: dashboard.origin,
    PATCHBAY_MCP_ORIGIN: mcp.origin,
    NODE_OPTIONS: '--import /fixture/github-transport.mjs --import /fixture/notion-transport.mjs',
    PATCHBAY_TEST_GITHUB_ORIGIN: 'http://github:8080',
    PATCHBAY_TEST_NOTION_ORIGIN: 'http://upstream:8080',
  }
  const composeEnv = installationEnvironment({
    ...appEnvironment,
    PATCHBAY_IMAGE: image,
    PATCHBAY_POSTGRES_PASSWORD: databasePassword,
    PATCHBAY_PUBLISH_PORT: String(dashboardPort),
    PATCHBAY_MCP_PUBLISH_PORT: String(mcpPort),
  })
  const docker = async (
    args: string[],
    { input, env }: { input?: string; env?: NodeJS.ProcessEnv } = {},
  ) => {
    const result = await command('docker', args, input, env)

    return result.stdout
  }
  const imageId = await docker(['image', 'inspect', '--format', '{{.Id}}', image])
  const override = join(directory, 'fixture.yaml')
  const recoveryOverride = join(directory, 'recovery.yaml')
  await writeFile(
    override,
    JSON.stringify({
      services: {
        patchbay: {
          platform,
          volumes: fixtureMounts,
          environment: {
            NODE_OPTIONS: appEnvironment.NODE_OPTIONS,
            PATCHBAY_TEST_GITHUB_ORIGIN: appEnvironment.PATCHBAY_TEST_GITHUB_ORIGIN,
            PATCHBAY_TEST_NOTION_ORIGIN: appEnvironment.PATCHBAY_TEST_NOTION_ORIGIN,
          },
        },
      },
      volumes: { installation: { name: appVolume } },
    }),
  )
  const restoreVolume = `${name}-recovery`
  await writeFile(
    recoveryOverride,
    JSON.stringify({
      services: {
        patchbay: {
          volumes: [`restoration:${dataDir}`],
          environment: {
            PATCHBAY_DATA_DIR: restoredDataDir,
            PATCHBAY_DATABASE_URL: `postgresql://patchbay:${databasePassword}@postgres:5432/patchbay_restored`,
          },
        },
      },
      volumes: { restoration: { name: restoreVolume } },
    }),
    { mode: 0o600 },
  )
  let restored = false
  const compose = (args: string[], input?: string, includeRecovery = restored) =>
    docker(
      [
        'compose',
        '--env-file',
        '/dev/null',
        '--project-name',
        name,
        '--file',
        rootCompose,
        '--file',
        override,
        ...(includeRecovery ? ['--file', recoveryOverride] : []),
        ...args,
      ],
      { env: composeEnv, ...(input === undefined ? {} : { input }) },
    )
  if (mode === 'compose') {
    cleanup.push(async () => {
      const down = ['down', '--volumes', '--remove-orphans']
      try {
        if (restored) {
          await compose(down)
        }
      } finally {
        await compose(down, undefined, false)
      }
    })
    await compose(['config', '--quiet'])
    await compose(['up', '--detach', '--wait', 'postgres'])
    await compose(['create', '--no-build', '--pull', 'never', 'patchbay'])
  } else {
    await docker(['network', 'create', network])
    cleanup.push(() => docker(['network', 'rm', network]))
    for (const volume of [appVolume, databaseName]) {
      await docker(['volume', 'create', volume])
      cleanup.push(() => docker(['volume', 'rm', volume]))
    }
    const postgresImage = await compose(['config', '--images', 'postgres'])
    await docker(
      [
        'create',
        '--name',
        databaseName,
        '--platform',
        platform,
        '--network',
        network,
        '--network-alias',
        'managed-postgres',
        '--volume',
        `${databaseName}:/var/lib/postgresql`,
        '--env',
        'POSTGRES_USER=patchbay',
        '--env',
        'POSTGRES_DB=patchbay',
        '--env',
        'POSTGRES_PASSWORD',
        '--health-cmd',
        'pg_isready -h 127.0.0.1 -U patchbay -d patchbay',
        '--health-interval',
        '2s',
        postgresImage,
      ],
      { env: { ...process.env, POSTGRES_PASSWORD: databasePassword } },
    )
    cleanup.push(() => docker(['rm', '--force', databaseName]))
    await docker(['start', databaseName])
    await healthy(databaseName)
  }

  const databaseId = () =>
    mode === 'compose' ? compose(['ps', '--quiet', 'postgres']) : Promise.resolve(databaseName)
  expect(await docker(['port', await databaseId()])).toBe('')
  async function startPeer(
    peer: string,
    alias: string,
    file: string,
    args: string[],
    env?: NodeJS.ProcessEnv,
  ) {
    await docker(
      [
        'create',
        '--pull=never',
        '--platform',
        platform,
        '--name',
        peer,
        '--network',
        network,
        '--network-alias',
        alias,
        '--no-healthcheck',
        '--publish',
        '127.0.0.1::8080',
        '--volume',
        `${join(fixtureDirectory, file)}:/fixture/${file}:ro`,
        ...(env ? ['--env', 'DASHBOARD_ORIGIN'] : []),
        '--entrypoint',
        'node',
        imageId,
        ...args,
      ],
      env ? { env } : {},
    )
    cleanup.push(() => docker(['rm', '--force', peer]))
    await docker(['start', peer])
    const published = await docker(['port', peer, '8080/tcp'])

    return `http://${published}`
  }
  const githubOrigin = await startPeer(
    githubName,
    'github',
    'github-server.ts',
    [
      '--input-type=module',
      '-e',
      "import { githubServer } from '/fixture/github-server.ts'; githubServer(process.env.DASHBOARD_ORIGIN).server.listen(8080, '0.0.0.0')",
    ],
    { ...process.env, DASHBOARD_ORIGIN: dashboard.origin },
  )
  const upstreamOrigin = await startPeer(upstreamName, 'upstream', 'docker-upstream.mjs', [
    '/fixture/docker-upstream.mjs',
  ])
  const github = githubBrowserFixture(githubOrigin)
  const databaseUrl = `postgresql://patchbay:${databasePassword}@managed-postgres:5432/patchbay`
  const standaloneEnvironment = {
    ...appEnvironment,
    PATCHBAY_MCP_PORT: '4000',
    PATCHBAY_DATABASE_URL: databaseUrl,
  }
  const standalone = (options: string[], args: string[], input?: string) =>
    docker(
      [
        'run',
        '--rm',
        '--pull=never',
        '--platform',
        platform,
        '--network',
        network,
        '--security-opt',
        'no-new-privileges:true',
        '--cap-drop',
        'ALL',
        '--volume',
        `${appVolume}:${dataDir}`,
        ...fixtureMounts.flatMap((mount) => ['--volume', mount]),
        ...Object.keys(standaloneEnvironment).flatMap((key) => ['--env', key]),
        ...options,
        imageId,
        ...args,
      ],
      {
        env: installationEnvironment(standaloneEnvironment),
        ...(input === undefined ? {} : { input }),
      },
    )
  if (mode === 'external') {
    cleanup.push(async () => {
      const running = await docker([
        'ps',
        '--all',
        '--quiet',
        '--filter',
        `name=^${applicationName}$`,
      ])
      if (running) {
        await docker(['rm', '--force', applicationName])
      }
    })
  }

  const appId = () =>
    mode === 'compose'
      ? compose(['ps', '--quiet', 'patchbay'])
      : docker(['inspect', '--format', '{{.Id}}', applicationName])

  async function healthy(container: string) {
    await expect
      .poll(() => docker(['inspect', '--format', '{{.State.Health.Status}}', container]), {
        timeout: 45_000,
      })
      .toBe('healthy')
  }

  async function start({ githubEnabled = true, recreate = false } = {}) {
    if (githubEnabled) {
      const githubEnv = {
        PATCHBAY_GITHUB_CLIENT_ID: clientId,
        PATCHBAY_GITHUB_CLIENT_SECRET: clientSecret,
      }
      Object.assign(composeEnv, githubEnv)
      Object.assign(standaloneEnvironment, githubEnv)
    }
    if (mode === 'compose') {
      await compose([
        'up',
        '--detach',
        '--no-build',
        '--pull',
        'never',
        ...(recreate ? ['--force-recreate'] : []),
        '--wait',
        '--wait-timeout',
        '60',
      ])
    } else {
      await standalone(
        [
          '--detach',
          '--name',
          applicationName,
          '--publish',
          `127.0.0.1:${dashboardPort}:7331`,
          '--publish',
          `127.0.0.1:${mcpPort}:4000`,
        ],
        [],
      )
      await healthy(applicationName)
    }
    expect(await docker(['inspect', '--format', '{{.Image}}', await appId()])).toBe(imageId)
  }

  const stop = () =>
    mode === 'compose'
      ? compose(['stop', 'patchbay'])
      : docker(['stop', '--time', '10', applicationName])

  const stoppedCli = (args: string[], input?: string, options: string[] = []) =>
    mode === 'compose'
      ? compose(['run', '--rm', '--no-deps', '-T', ...options, 'patchbay', ...args], input)
      : standalone(['--interactive', ...options], args, input)

  const status = async () => {
    const response = await dashboard.request('/api/installation/status')

    return installationStatusSchema.parse(await response.json())
  }

  return {
    dashboard,
    mcp,
    start,
    stop,
    status,
    stoppedCli,
    github,
    appId,
    databaseId,
    upstreamCredential,
    async restart() {
      await compose(['restart', 'patchbay'])
      await healthy(await appId())
    },
    async checkLogs(...secrets: string[]) {
      const logs = await command('docker', ['logs', await appId()])
      const output = logs.stdout + logs.stderr
      expect(
        [databasePassword, clientSecret, upstreamCredential, ...secrets].some((secret) =>
          output.includes(secret),
        ),
      ).toBe(false)
    },
    async setup(path: string) {
      const code = `${path}/setup-code`
      await stoppedCli(['operator', 'setup', '--data-dir', path, '--output', code])
      const contents = await stoppedCli([code], undefined, ['--entrypoint', 'cat'])
      await stoppedCli([code], undefined, ['--entrypoint', 'rm'])

      return contents
    },
    async restore(archive: string, secret: string) {
      await compose(['exec', '-T', 'postgres', 'createdb', '-U', 'patchbay', 'patchbay_restored'])
      restored = true
      return stoppedCli(
        [
          'backup',
          'restore',
          '--input',
          `/archive/${archive}`,
          '--data-dir',
          restoredDataDir,
          '--origin',
          dashboard.origin,
          '--backup-secret-stdin',
          '--yes',
          '--json',
        ],
        secret,
        ['--volume', `${appVolume}:/archive:ro`],
      )
    },
    async upstreamEvidence() {
      const response = await fetch(`${upstreamOrigin}/evidence`)
      expect(response.status).toBe(200)

      return response.json()
    },
  }
}
