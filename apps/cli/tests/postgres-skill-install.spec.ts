import { hash } from 'node:crypto'
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import {
  skillCreateOutputSchema,
  skillGetOutputSchema,
  skillListOutputSchema,
  skillSyncOutputSchema,
  skillUpdateOutputSchema,
} from '@patchbay/contracts'
import { expect, test as installationTest } from './installation.js'
import {
  connectMcp,
  delegate,
  personalClient,
  personalInstallation,
} from './personal-mcp-fixture.js'
import { postgresTest as test } from './postgres-installation.js'
import {
  callSkillTool,
  changeSkillsAccess,
  describeSkillTool,
  openSkillsAccess,
} from './skills-fixture.js'

const rootFile = 'SKILL.md'
const fixtureRoot =
  '\uFEFF---\r\nname: >- # loader label\r\n  utility-fixture\r\ndescription: "Grüße"\r\nmetadata:\r\n  author: fixture\r\n  patchbay-scope: stale\r\n---\r\nKeep this text.\r\n'
const supportingPath = 'scripts/data.sh'
const supportingBytes = Buffer.from([0x00, 0xff, 0x0d, 0x0a])
const fixtureFiles = [
  { path: rootFile, encoding: 'utf-8', content: fixtureRoot },
  { path: supportingPath, encoding: 'base64', content: supportingBytes.toString('base64') },
]

function mcpError(code: string) {
  return { code: -32602, data: { code } }
}

// Test-only verifier using the workflow's byte format and the directory's observed files.
async function checksumOnDisk(directory: string) {
  const tree = await readdir(directory, { recursive: true, withFileTypes: true })
  const records = await Promise.all(
    tree
      .filter((entry) => entry.isFile())
      .map(async (entry) => {
        const location = join(entry.parentPath, entry.name)
        const path = relative(directory, location).split(sep).join('/')
        const bytes = await readFile(location)
        const normalized =
          path === rootFile
            ? Buffer.from(
                bytes
                  .toString('utf8')
                  .replace(
                    /^( {2}patchbay-sha256: ")[0-9a-f]{64}("\r?)$/m,
                    `$1${'0'.repeat(64)}$2`,
                  ),
              )
            : bytes
        return hash('sha256', path) + hash('sha256', normalized)
      }),
  )
  return hash('sha256', records.sort().join(''))
}

test('a Read Client can request the Skills sync workflow through OAuth', async ({
  page,
  installation,
}) => {
  test.setTimeout(90_000)
  const app = await personalInstallation(installation)
  const clientName = 'Local Skills Client'
  const client = await personalClient(installation.url, clientName)
  try {
    await app.claim(page)
    const resource = `${installation.url}/mcp`
    const tokens = await delegate(page, client, resource)
    const mcp = await connectMcp(resource, tokens.access_token)
    try {
      await openSkillsAccess(page, installation.url, clientName)
      await changeSkillsAccess(page, 'Read')
      const { connectionId, toolId, definitionFingerprint } = await describeSkillTool(
        mcp,
        'skills.sync',
      )
      const result = await mcp.callTool({
        name: 'patchbay.call',
        arguments: { connectionId, toolId, definitionFingerprint, arguments: {} },
      })
      const workflow = skillSyncOutputSchema.parse(result.structuredContent)
      expect(workflow).toMatchObject({
        version: 1,
        steps: expect.arrayContaining([expect.stringContaining('explicitly asks')]),
        checksum: expect.stringContaining('SHA-256'),
      })
      expect(result.content).toEqual([
        { type: 'text', text: JSON.stringify(result.structuredContent) },
      ])
      expect(workflow.steps.join('\n')).toContain('Contact only the selected Patchbay source')
      await expect(
        mcp.callTool({
          name: 'patchbay.call',
          arguments: { connectionId, toolId, definitionFingerprint, arguments: { extra: true } },
        }),
      ).rejects.toMatchObject(mcpError('INPUT_INVALID'))
    } finally {
      await mcp.close()
    }
  } finally {
    await client.close()
    await app.close()
  }
})

test('OAuth delivers a prefixed install bundle with exact bytes and in-bundle ownership', async ({
  page,
  installation,
}) => {
  test.setTimeout(90_000)
  await using cleanup = new AsyncDisposableStack()
  const app = await personalInstallation(installation)
  cleanup.defer(app.close)
  const clientName = 'Install Bundle Client'
  const client = await personalClient(installation.url, clientName)
  cleanup.defer(client.close)
  await app.claim(page)
  const resource = `${installation.url}/mcp`
  const tokens = await delegate(page, client, resource)
  const mcp = await connectMcp(resource, tokens.access_token)
  cleanup.defer(() => mcp.close())
  await openSkillsAccess(page, installation.url, clientName)
  await changeSkillsAccess(page, 'Write')
  const create = await describeSkillTool(mcp, 'skills.create')
  const created = await callSkillTool(mcp, create, { files: fixtureFiles })
  const saved = skillCreateOutputSchema.parse(created)
  const pinned = { skillId: saved.skillId, revision: saved.revision }
  const longName = 'a'.repeat(64)
  const second = await callSkillTool(mcp, create, {
    files: [
      {
        ...fixtureFiles[0],
        content: `---\nname: ${longName}\ndescription: Fixture for the name limit.\n---\n`,
      },
    ],
  })
  const longSkill = skillCreateOutputSchema.parse(second)
  const list = await describeSkillTool(mcp, 'skills.list')
  const get = await describeSkillTool(mcp, 'skills.get')
  const beforePrefix = await callSkillTool(mcp, list, { limit: 1 })
  const previous = skillListOutputSchema.parse(beforePrefix)
  expect(previous).toMatchObject({
    complete: false,
    nextCursor: expect.any(String),
    localSyncPrefix: null,
  })
  const installArgs = { ...pinned, format: 'install-v1' }
  const beforeInstall = await callSkillTool(mcp, get, installArgs)
  const unprefixed = skillGetOutputSchema.parse(beforeInstall)
  expect(unprefixed).toMatchObject({ ...pinned, localSyncName: 'utility-fixture' })

  await page.goto(saved.dashboardUrl)
  const prefix = page.getByRole('textbox', { name: 'Local sync prefix' })
  const savePrefix = page.getByRole('button', { name: 'Save prefix' })
  await prefix.fill('PB')
  await expect(savePrefix).toBeDisabled()
  await prefix.fill('pb')
  await savePrefix.click()
  await expect(page.getByText('pb-utility-fixture', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: /utility-fixture/ })).toContainText('pb')
  await expect(page.getByRole('heading', { name: 'utility-fixture' })).toBeVisible()
  await openSkillsAccess(page, installation.url, clientName)
  await changeSkillsAccess(page, 'Read')

  await expect(
    callSkillTool(mcp, list, { limit: 1, cursor: previous.nextCursor }),
  ).rejects.toMatchObject(mcpError('SKILL_CATALOG_CHANGED'))
  const firstResult = await callSkillTool(mcp, list, { limit: 1 })
  const first = skillListOutputSchema.parse(firstResult)
  const lastResult = await callSkillTool(mcp, list, { limit: 1, cursor: first.nextCursor })
  const last = skillListOutputSchema.parse(lastResult)
  const binding = {
    version: 1,
    installationId: previous.installationId,
    scopeId: previous.scopeId,
    workspaceId: saved.workspaceId,
    status: 'enabled',
    localSyncPrefix: 'pb',
  }
  const catalogEntries = [
    { ...saved, localSyncName: 'pb-utility-fixture' },
    { ...longSkill, localSyncName: null },
  ].sort((a, b) => a.skillId.localeCompare(b.skillId))
  expect(first).toEqual({
    ...binding,
    entries: catalogEntries.slice(0, 1),
    complete: false,
    nextCursor: expect.any(String),
  })
  expect(last).toEqual({ ...binding, entries: catalogEntries.slice(1), complete: true })
  await expect(
    callSkillTool(mcp, get, { ...installArgs, skillId: longSkill.skillId }),
  ).rejects.toMatchObject(mcpError('INPUT_INVALID'))
  await expect(callSkillTool(mcp, get, { ...pinned, format: 'install-v2' })).rejects.toMatchObject(
    mcpError('INPUT_INVALID'),
  )

  const authored = await callSkillTool(mcp, get, pinned)
  const install = await callSkillTool(mcp, get, installArgs)
  const { version, installationId, scopeId, workspaceId } = first
  const source = { version, installationId, scopeId, workspaceId }
  expect(authored).toEqual({ ...saved, ...source, files: fixtureFiles })
  const { files } = skillGetOutputSchema.parse(install)
  expect(install).toEqual({
    ...saved,
    ...source,
    format: 'install-v1',
    localSyncName: 'pb-utility-fixture',
    files,
  })
  expect(files[1]).toEqual(fixtureFiles[1])

  const directory = join(installation.directory, 'pb-utility-fixture')
  for (const { path, content, encoding } of files) {
    const target = join(directory, path)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, Buffer.from(content, encoding))
  }
  const expectedChecksum = await checksumOnDisk(directory)
  const expectedRoot = [
    '\uFEFF---',
    'name: >- # loader label',
    '  pb-utility-fixture',
    'description: "Grüße"',
    'metadata:',
    '  author: fixture',
    `  patchbay-scope: "${scopeId}"`,
    `  patchbay-skill: "${saved.skillId}"`,
    '  patchbay-revision: "1"',
    `  patchbay-sha256: "${expectedChecksum}"`,
    '---',
    'Keep this text.',
    '',
  ].join('\r\n')
  const installedRoot = await readFile(join(directory, rootFile))
  expect(installedRoot).toEqual(Buffer.from(expectedRoot))
  expect(unprefixed.files[0]?.content).not.toContain(expectedChecksum)
  const installedSupporting = await readFile(join(directory, supportingPath))
  expect(installedSupporting).toEqual(supportingBytes)

  const extra = join(directory, 'extra.txt')
  await writeFile(extra, 'local file')
  expect(await checksumOnDisk(directory)).not.toBe(expectedChecksum)
  await rm(extra)
  await writeFile(join(directory, supportingPath), 'local edit')
  expect(await checksumOnDisk(directory)).not.toBe(expectedChecksum)
  await expect(callSkillTool(mcp, get, pinned)).resolves.toEqual(authored)

  await app.restart()
  await expect(callSkillTool(mcp, get, installArgs)).resolves.toEqual(install)
  await expect(callSkillTool(mcp, list, { limit: 1 })).resolves.toMatchObject({
    ...binding,
    entries: catalogEntries.slice(0, 1),
  })
  await changeSkillsAccess(page, 'Write')
  const update = await describeSkillTool(mcp, 'skills.update', 'mutating')
  expect(update.description).toContain('skills.sync')
  const renamedResult = await callSkillTool(mcp, update, {
    ...pinned,
    files: [
      { ...fixtureFiles[0], content: fixtureRoot.replace('utility-fixture', 'new-fixture') },
      fixtureFiles[1],
    ],
  })
  const renamed = skillUpdateOutputSchema.parse(renamedResult)
  expect(renamed).toMatchObject({ skillId: pinned.skillId, revision: 2 })
  await expect(callSkillTool(mcp, get, installArgs)).rejects.toMatchObject(
    mcpError('SKILL_REVISION_CHANGED'),
  )
  const renamedResultBundle = await callSkillTool(mcp, get, { ...installArgs, revision: 2 })
  const renamedBundle = skillGetOutputSchema.parse(renamedResultBundle)
  expect(renamedBundle).toMatchObject({ ...source, ...renamed, localSyncName: 'pb-new-fixture' })
  expect(renamedBundle.files[0]?.content).toContain(`patchbay-skill: "${pinned.skillId}"`)
  expect(renamedBundle.files[0]?.content).toContain('patchbay-revision: "2"')
  expect(renamedBundle.files[0]?.content).not.toContain(expectedChecksum)

  const legacyFiles = [
    {
      ...fixtureFiles[0],
      content:
        '---\nname: new-fixture\ndescription: A previously valid skill.\nmetadata: legacy\n---\n',
    },
  ]
  const legacyResult = await callSkillTool(mcp, update, {
    ...pinned,
    revision: renamed.revision,
    files: legacyFiles,
  })
  const legacy = skillUpdateOutputSchema.parse(legacyResult)
  await expect(
    callSkillTool(mcp, get, { ...installArgs, revision: legacy.revision }),
  ).rejects.toMatchObject(mcpError('INPUT_INVALID'))
  await expect(
    callSkillTool(mcp, get, { skillId: legacy.skillId, revision: legacy.revision }),
  ).resolves.toMatchObject({ files: legacyFiles })
})

installationTest(
  'the installation CLI keeps maintenance commands and rejects Skills sync',
  async ({ installation }) => {
    const help = await installation.launch(['--help']).result()
    expect(help.code, help.stderr).toBe(0)
    for (const command of ['serve', 'status', 'operator', 'backup export', 'backup restore']) {
      expect(help.stdout).toContain(`patchbay ${command}`)
    }
    expect(help.stdout).not.toContain('skills sync')
    const removed = await installation.launch(['skills', 'sync', '--help']).result()
    expect(removed.code).toBe(1)
    expect(removed.stderr).toContain('COMMAND_INVALID')
  },
)
