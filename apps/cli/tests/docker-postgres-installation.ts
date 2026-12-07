import { randomBytes, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getCACertificates, setDefaultCACertificates } from 'node:tls'
import { fileURLToPath } from 'node:url'
import { installationStatusSchema } from '@patchbay/contracts'
import { tryCatch } from '@patchbay/utils'
import { expect } from '@playwright/test'
import { command, dockerOutput as docker } from './docker-command.js'
import { clientId, clientSecret } from './fixtures/github-server.js'
import { githubBrowserFixture } from './github-fixture.js'
import { availableLoopbackPort, installationEnvironment } from './installation.js'
import { createTlsProxy } from './tls-proxy.js'

export const dataDir = '/var/lib/patchbay'
export const restoredDataDir = `${dataDir}/restored`

const rootCompose = fileURLToPath(new URL('../../../compose.yaml', import.meta.url))
const fixtureDirectory = fileURLToPath(new URL('./fixtures/', import.meta.url))
const upstreamCredential = 'docker-account-secret-canary'
const githubEnvironment = {
  GITHUB_CLIENT_ID: clientId,
  GITHUB_CLIENT_SECRET: clientSecret,
}

type ReleaseSelection = {
  mode: 'compose' | 'external'
  image: string
  platform: string
}
type ComposeOptions = { input?: string; files?: string[]; environment?: Record<string, string> }
type CliOptions = { input?: string; container?: string; entrypoint?: string; volume?: string }
type StartOptions = { githubEnabled?: boolean; recreate?: boolean }
type Cleanup = (operation: () => Promise<unknown>) => void

async function inspect(container: string, template: string) {
  return docker(['inspect', '--format', template, container])
}

async function healthy(container: string) {
  await expect
    .poll(() => inspect(container, '{{.State.Health.Status}}'), { timeout: 45_000 })
    .toBe('healthy')
}

export async function withDockerRelease(
  selection: ReleaseSelection,
  use: (release: Awaited<ReturnType<typeof dockerRelease>>) => Promise<void>,
) {
  const cleanup: Array<() => Promise<unknown>> = []
  const [failure] = await tryCatch(async () => {
    const release = await dockerRelease(selection, (operation) => cleanup.push(operation))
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

type LauncherSettings = {
  selection: ReleaseSelection
  name: string
  network: string
  installationVolume: string
  directory: string
  imageId: string
  dashboardPort: number
  mcpPort: number
  databasePassword: string
  fixtureMounts: string[]
  appEnvironment: {
    PATCHBAY_ORIGIN: string
    PATCHBAY_MCP_ORIGIN: string
    NODE_OPTIONS: string
    PATCHBAY_TEST_GITHUB_ORIGIN: string
    PATCHBAY_TEST_NOTION_ORIGIN: string
  }
  compose: (args: string[], options?: ComposeOptions) => Promise<string>
  defer: Cleanup
}

async function composeLauncher(settings: LauncherSettings) {
  const { selection, installationVolume, directory, databasePassword, appEnvironment } = settings
  const fixtureFile = join(directory, 'fixture.yaml')
  const recoveryFile = join(directory, 'recovery.yaml')
  await writeFile(
    fixtureFile,
    JSON.stringify({
      services: {
        patchbay: {
          platform: selection.platform,
          volumes: settings.fixtureMounts,
          environment: {
            NODE_OPTIONS: appEnvironment.NODE_OPTIONS,
            PATCHBAY_TEST_GITHUB_ORIGIN: appEnvironment.PATCHBAY_TEST_GITHUB_ORIGIN,
            PATCHBAY_TEST_NOTION_ORIGIN: appEnvironment.PATCHBAY_TEST_NOTION_ORIGIN,
          },
        },
      },
      volumes: { installation: { name: installationVolume } },
    }),
  )
  await writeFile(
    recoveryFile,
    JSON.stringify({
      services: {
        patchbay: {
          volumes: [`restoration:${dataDir}`],
          environment: {
            PATCHBAY_DATA_DIR: restoredDataDir,
            DATABASE_URL: `postgresql://patchbay:${databasePassword}@postgres:5432/patchbay_restored`,
          },
        },
      },
      volumes: { restoration: { name: `${settings.name}-recovery` } },
    }),
    { mode: 0o600 },
  )
  let restored = false
  let githubEnabled = false

  async function compose(args: string[], input?: string, recovery = restored) {
    const files = recovery ? [fixtureFile, recoveryFile] : [fixtureFile]
    const environment = githubEnabled ? githubEnvironment : {}

    return settings.compose(args, { files, environment, ...(input === undefined ? {} : { input }) })
  }

  const down = ['down', '--volumes', '--remove-orphans']
  settings.defer(async () => {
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

  const appId = () => compose(['ps', '--quiet', 'patchbay'])
  const databaseId = () => compose(['ps', '--quiet', 'postgres'])
  const stoppedCli = (
    args: string[],
    { container, entrypoint, volume, input }: CliOptions = {},
  ) => {
    return compose(
      [
        'run',
        '--no-deps',
        '-T',
        ...(container ? ['--name', container] : ['--rm']),
        ...(entrypoint ? ['--entrypoint', entrypoint] : []),
        ...(volume ? ['--volume', volume] : []),
        'patchbay',
        ...args,
      ],
      input,
    )
  }

  return {
    mode: 'compose' as const,
    appId,
    databaseId,
    stoppedCli,
    async start({ githubEnabled: enableGitHub = true, recreate = false }: StartOptions = {}) {
      githubEnabled = enableGitHub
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
    },
    stop: () => compose(['stop', 'patchbay']),
    async restart() {
      await compose(['restart', 'patchbay'])
      const container = await appId()
      await healthy(container)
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
          appEnvironment.PATCHBAY_ORIGIN,
          '--backup-secret-stdin',
          '--yes',
          '--json',
        ],
        { input: secret, volume: `${installationVolume}:/archive:ro` },
      )
    },
  }
}

async function externalLauncher(settings: LauncherSettings) {
  const { name, network, installationVolume, selection, imageId, databasePassword, defer } =
    settings
  const applicationName = `${name}-application`
  const databaseName = `${name}-database`

  await docker(['network', 'create', network])
  defer(() => docker(['network', 'rm', network]))
  for (const volume of [installationVolume, databaseName]) {
    await docker(['volume', 'create', volume])
    defer(() => docker(['volume', 'rm', volume]))
  }

  const postgresImage = await settings.compose(['config', '--images', 'postgres'])
  await docker(
    [
      'create',
      '--name',
      databaseName,
      '--platform',
      selection.platform,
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
  defer(() => docker(['rm', '--force', databaseName]))
  await docker(['start', databaseName])
  await healthy(databaseName)

  defer(async () => {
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

  const appEnvironment: Record<string, string> = {
    ...settings.appEnvironment,
    PATCHBAY_MCP_PORT: '4000',
    DATABASE_URL: `postgresql://patchbay:${databasePassword}@managed-postgres:5432/patchbay`,
  }

  function run(options: string[], args: string[], input?: string) {
    return docker(
      [
        'run',
        '--pull=never',
        '--platform',
        selection.platform,
        '--network',
        network,
        '--security-opt',
        'no-new-privileges:true',
        '--cap-drop',
        'ALL',
        '--volume',
        `${installationVolume}:${dataDir}`,
        ...settings.fixtureMounts.flatMap((mount) => ['--volume', mount]),
        ...Object.keys(appEnvironment).flatMap((key) => ['--env', key]),
        ...options,
        imageId,
        ...args,
      ],
      {
        env: installationEnvironment(appEnvironment),
        ...(input === undefined ? {} : { input }),
      },
    )
  }

  return {
    mode: 'external' as const,
    appId: () => inspect(applicationName, '{{.Id}}'),
    databaseId: () => Promise.resolve(databaseName),
    async start({ githubEnabled = true }: StartOptions = {}) {
      if (githubEnabled) {
        Object.assign(appEnvironment, githubEnvironment)
      }

      await run(
        [
          '--rm',
          '--detach',
          '--name',
          applicationName,
          '--publish',
          `127.0.0.1:${settings.dashboardPort}:7331`,
          '--publish',
          `127.0.0.1:${settings.mcpPort}:4000`,
          '--health-cmd',
          'node /opt/patchbay/healthcheck.mjs',
          '--health-interval',
          '5s',
          '--health-timeout',
          '3s',
          '--health-start-period',
          '30s',
        ],
        [],
      )
      await healthy(applicationName)
    },
    stop: () => docker(['stop', '--time', '10', applicationName]),
    stoppedCli(args: string[], { container, entrypoint, volume, input }: CliOptions = {}) {
      return run(
        [
          '--interactive',
          ...(container ? ['--name', container] : ['--rm']),
          ...(entrypoint ? ['--entrypoint', entrypoint] : []),
          ...(volume ? ['--volume', volume] : []),
        ],
        args,
        input,
      )
    },
  }
}

async function startPeer(
  settings: LauncherSettings,
  alias: string,
  file: string,
  args: string[],
  environment: Record<string, string> = {},
) {
  const peer = `${settings.name}-${alias}`
  await docker(
    [
      'create',
      '--pull=never',
      '--platform',
      settings.selection.platform,
      '--name',
      peer,
      '--network',
      settings.network,
      '--network-alias',
      alias,
      '--publish',
      '127.0.0.1::8080',
      '--volume',
      `${join(fixtureDirectory, file)}:/fixture/${file}:ro`,
      ...Object.keys(environment).flatMap((key) => ['--env', key]),
      '--entrypoint',
      'node',
      settings.imageId,
      ...args,
    ],
    { env: { ...process.env, ...environment } },
  )
  settings.defer(() => docker(['rm', '--force', '--volumes', peer]))
  await docker(['start', peer])
  const published = await docker(['port', peer, '8080/tcp'])

  return `http://${published}`
}

async function dockerRelease(selection: ReleaseSelection, defer: Cleanup) {
  const name = `patchbay-pg-${randomUUID()}`
  const dashboardPort = await availableLoopbackPort()
  const mcpPort = await availableLoopbackPort()
  const temporary = await mkdtemp(join(tmpdir(), 'patchbay-release-'))
  const directory = await realpath(temporary)
  defer(() => rm(directory, { recursive: true, force: true }))

  const mcpDirectory = join(directory, 'mcp')
  await mkdir(mcpDirectory)
  const dashboard = await createTlsProxy(
    directory,
    `http://127.0.0.1:${dashboardPort}`,
    '127.0.0.1',
  )
  defer(dashboard.close)
  const mcp = await createTlsProxy(mcpDirectory, `http://127.0.0.1:${mcpPort}`, 'localhost')
  defer(mcp.close)

  const trust = getCACertificates('default')
  const certificates = await Promise.all(
    [dashboard.certPath, mcp.certPath].map((path) => readFile(path, 'utf8')),
  )
  setDefaultCACertificates([...trust, ...certificates])
  defer(async () => setDefaultCACertificates(trust))

  const imageId = await inspect(selection.image, '{{.Id}}')
  const databasePassword = randomBytes(24).toString('hex')
  const appEnvironment = {
    AUTH_SECRET: randomBytes(32).toString('hex'),
    PATCHBAY_ORIGIN: dashboard.origin,
    PATCHBAY_MCP_ORIGIN: mcp.origin,
    NODE_OPTIONS: '--import /fixture/github-transport.mjs --import /fixture/notion-transport.mjs',
    PATCHBAY_TEST_GITHUB_ORIGIN: 'http://github:8080',
    PATCHBAY_TEST_NOTION_ORIGIN: 'http://upstream:8080',
  }
  const composeEnvironment = installationEnvironment({
    ...appEnvironment,
    PATCHBAY_IMAGE: selection.image,
    PATCHBAY_POSTGRES_PASSWORD: databasePassword,
    PATCHBAY_PUBLISH_PORT: String(dashboardPort),
    PATCHBAY_MCP_PUBLISH_PORT: String(mcpPort),
  })
  const settings = {
    selection,
    name,
    network: `${name}_default`,
    installationVolume: `${name}-app`,
    directory,
    imageId,
    dashboardPort,
    mcpPort,
    databasePassword,
    fixtureMounts: ['github-transport.mjs', 'notion-transport.mjs'].map(
      (file) => `${join(fixtureDirectory, file)}:/fixture/${file}:ro`,
    ),
    appEnvironment,
    compose(args: string[], { input, files = [], environment = {} }: ComposeOptions = {}) {
      return docker(
        [
          'compose',
          '--env-file',
          '/dev/null',
          '--project-name',
          name,
          '--file',
          rootCompose,
          ...files.flatMap((file) => ['--file', file]),
          ...args,
        ],
        {
          env: { ...composeEnvironment, ...environment },
          ...(input === undefined ? {} : { input }),
        },
      )
    },
    defer,
  }
  const launcher =
    selection.mode === 'compose'
      ? await composeLauncher(settings)
      : await externalLauncher(settings)
  const database = await launcher.databaseId()
  const published = await docker(['port', database])
  expect(published).toBe('')

  const githubOrigin = await startPeer(
    settings,
    'github',
    'github-server.ts',
    [
      '--input-type=module',
      '-e',
      "import { githubServer } from '/fixture/github-server.ts'; githubServer(process.env.DASHBOARD_ORIGIN).server.listen(8080, '0.0.0.0')",
    ],
    { DASHBOARD_ORIGIN: dashboard.origin },
  )
  const upstreamOrigin = await startPeer(settings, 'upstream', 'docker-upstream.mjs', [
    '/fixture/docker-upstream.mjs',
  ])

  return {
    ...launcher,
    dashboard,
    mcp,
    upstreamCredential,
    github: githubBrowserFixture(githubOrigin),
    clientStore(databaseName: 'patchbay' | 'patchbay_restored') {
      return {
        async execute(sql: string) {
          const container = await launcher.databaseId()
          await docker([
            'exec',
            container,
            'psql',
            '-X',
            '-v',
            'ON_ERROR_STOP=1',
            '-U',
            'patchbay',
            '-d',
            databaseName,
            '-c',
            sql,
          ])
        },
      }
    },
    async start(options?: StartOptions) {
      await launcher.start(options)
      const container = await launcher.appId()
      const runningImage = await inspect(container, '{{.Image}}')
      expect(runningImage).toBe(imageId)
    },
    async status() {
      const response = await dashboard.request('/api/installation/status')
      const body: unknown = await response.json()

      return installationStatusSchema.parse(body)
    },
    async checkLogs(...secrets: string[]) {
      const container = await launcher.appId()
      const logs = await command('docker', ['logs', container])
      const output = logs.stdout + logs.stderr
      expect(
        [databasePassword, clientSecret, upstreamCredential, ...secrets].some((secret) =>
          output.includes(secret),
        ),
      ).toBe(false)
    },
    async setup(path: string) {
      const output = `${path}/setup-code`
      const container = `${name}-proof`
      const privateFile = join(directory, 'setup-code')
      defer(async () => {
        const retained = await docker(['ps', '--all', '--quiet', '--filter', `name=^${container}$`])
        if (retained) {
          await docker(['rm', '--force', '--volumes', container])
        }
      })

      await launcher.stoppedCli(['operator', 'setup', '--data-dir', path, '--output', output], {
        container,
      })
      await docker(['cp', `${container}:${output}`, privateFile])
      const file = await stat(privateFile)
      expect(file.mode & 0o777).toBe(0o600)
      const contents = await readFile(privateFile, 'utf8')
      const proof = contents.trim()
      const logs = await command('docker', ['logs', container])
      expect((logs.stdout + logs.stderr).includes(proof)).toBe(false)

      await rm(privateFile)
      await docker(['rm', '--volumes', container])
      await launcher.stoppedCli([output], { entrypoint: 'rm' })

      return proof
    },
    async upstreamEvidence() {
      const response = await fetch(`${upstreamOrigin}/evidence`)
      expect(response.status).toBe(200)

      return response.json()
    },
  }
}
