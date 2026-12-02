import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { arch, platform } from 'node:os'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { tryCatch } from '../packages/utils/dist/index.js'

const execute = promisify(execFile)
const root = fileURLToPath(new URL('../', import.meta.url))
const [image, target, destination] = process.argv.slice(2)
if (!image || !['linux/arm64', 'linux/amd64'].includes(target ?? '') || !destination) {
  throw new Error(
    'Use: node scripts/verify-docker-image.mjs IMAGE linux/arm64|linux/amd64 NEW_EVIDENCE_DIR.',
  )
}
await mkdir(destination, { mode: 0o700 })
const receipt = {
  image,
  target,
  host: { platform: platform(), arch: arch(), node: process.version },
  startedAt: new Date().toISOString(),
}
const started = performance.now()
// biome-ignore lint/suspicious/noUndeclaredEnvVars: this driver runs directly outside Turborepo.
const sqliteSeedImage = process.env.PATCHBAY_DOCKER_SQLITE_BASE_IMAGE

async function command(program, args, timeout = 60_000) {
  return execute(program, args, {
    cwd: root,
    timeout,
    maxBuffer: 16 * 1024 * 1024,
    env: {
      ...process.env,
      PATCHBAY_DOCKER_IMAGE: image,
      PATCHBAY_DOCKER_PLATFORM: target,
    },
  })
}

async function save(name, value) {
  await writeFile(
    resolve(destination, name),
    typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`,
    { mode: 0o600 },
  )
}

async function source() {
  const head = await command('git', ['rev-parse', 'HEAD'])
  const files = await command('git', ['ls-files', '-z'])
  const hashes = {}
  for (const path of files.stdout.split('\0').filter(Boolean)) {
    const bytes = await readFile(resolve(root, path))
    hashes[path] = createHash('sha256').update(bytes).digest('hex')
  }

  return { head: head.stdout.trim(), hashes }
}

const inputs = await source()
await save('source.json', inputs)
receipt.sourceHead = inputs.head

async function verify() {
  const engine = await command('docker', ['version', '--format', '{{json .}}'])
  receipt.docker = JSON.parse(engine.stdout)

  const inspect = await command('docker', ['image', 'inspect', image])
  const info = JSON.parse(inspect.stdout)[0]
  await save('image.json', info)
  receipt.imageId = info.Id

  if (info.Os !== 'linux' || info.Architecture !== target.split('/')[1]) {
    throw new Error('The loaded image does not match the selected target.')
  }

  if (sqliteSeedImage) {
    const seed = await command('docker', [
      'image',
      'inspect',
      '--format',
      '{{.Id}}',
      sqliteSeedImage,
    ])
    receipt.sqliteSeedImage = { tag: sqliteSeedImage, id: seed.stdout.trim() }
  }

  const nativeProgram = `
    const { createRequire } = require('node:module');
    const { realpathSync } = require('node:fs');
    const load = createRequire(realpathSync('/opt/patchbay/apps/server/node_modules/@patchbay/services/package.json'));
    const Database = load('better-sqlite3');
    const database = new Database(':memory:');
    const report = process.report.getReport();
    console.log(JSON.stringify({
      platform: process.platform, arch: process.arch, node: process.version,
      abi: process.versions.modules, napi: process.versions.napi,
      glibc: report.header.glibcVersionRuntime,
      sqlite: database.prepare('select sqlite_version() as version').get().version,
      addons: report.sharedObjects.filter(path => path.endsWith('.node'))
    }));
    database.close();
  `
  const native = await command('docker', [
    'run',
    '--rm',
    '--pull=never',
    '--platform',
    target,
    '--entrypoint',
    'node',
    '--workdir',
    '/tmp',
    image,
    '-e',
    nativeProgram,
  ])
  receipt.native = JSON.parse(native.stdout)

  if (
    receipt.native.platform !== 'linux' ||
    receipt.native.arch !== (target === 'linux/amd64' ? 'x64' : 'arm64') ||
    !receipt.native.glibc
  ) {
    throw new Error('Native execution does not match the selected Linux/glibc target.')
  }

  await save('native.log', native.stdout + native.stderr)

  const args = [
    '--filter',
    '@patchbay/cli',
    'exec',
    'playwright',
    'test',
    'tests/docker.spec.ts',
    'tests/docker-postgres.spec.ts',
  ]
  receipt.command = ['pnpm', ...args]
  const result = await command('pnpm', args, 360_000)
  await save('compose.log', result.stdout + result.stderr)
}

try {
  const [error] = await tryCatch(verify)
  if (error) {
    receipt.exit = 1
    await save('failure.log', `${error.stdout ?? ''}${error.stderr ?? ''}\n${error.message}\n`)
    process.exitCode = 1
  } else {
    receipt.exit = 0
  }
} finally {
  receipt.finishedAt = new Date().toISOString()
  receipt.elapsedSeconds = (performance.now() - started) / 1000

  const finalInputs = await source()
  receipt.endHead = finalInputs.head
  const trackedPaths = new Set([...Object.keys(inputs.hashes), ...Object.keys(finalInputs.hashes)])
  receipt.changedInputs = [...trackedPaths].filter(
    (path) => inputs.hashes[path] !== finalInputs.hashes[path],
  )

  const finalImage = await command('docker', ['image', 'inspect', '--format', '{{.Id}}', image])
  receipt.endImageId = finalImage.stdout.trim()
  if (sqliteSeedImage && receipt.sqliteSeedImage) {
    const finalSeed = await command('docker', [
      'image',
      'inspect',
      '--format',
      '{{.Id}}',
      sqliteSeedImage,
    ])
    receipt.sqliteSeedImage.endId = finalSeed.stdout.trim()
    if (receipt.sqliteSeedImage.id !== receipt.sqliteSeedImage.endId) {
      receipt.exit = 1
      process.exitCode = 1
    }
  }

  if (
    receipt.endHead !== receipt.sourceHead ||
    receipt.changedInputs.length > 0 ||
    receipt.endImageId !== receipt.imageId
  ) {
    receipt.exit = 1
    process.exitCode = 1
  }

  await save('receipt.json', receipt)
  console.log(JSON.stringify(receipt, null, 2))
}
