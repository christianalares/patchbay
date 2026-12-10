import { hash } from 'node:crypto'
import { mkdir, readdir, readFile, rm, rmdir, symlink, writeFile } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import {
  skillCreateOutputSchema,
  skillGetOutputSchema,
  skillListOutputSchema,
  skillSyncOutputSchema,
  skillUpdateOutputSchema,
} from '@patchbay/contracts'
import { openClientAction } from './client-controls.js'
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
  legacySkillScopeId,
  openSkillsAccess,
} from './skills-fixture.js'

const rootFile = 'SKILL.md'
const fixtureRoot =
  '\uFEFF---\r\nname: >- # loader label\r\n  utility-fixture\r\ndescription: "Grüße"\r\nmetadata:\r\n  author: fixture\r\n  patchbay-scope: stale\r\n---\r\nKeep this text.\r\n'
const supportingPath = 'scripts/data.sh'
const supportingBytes = Buffer.from([0x00, 0xff, 0x0d, 0x0a])
const displayPath = 'agents/openai.yaml'
const authoredDisplay =
  'interface:\r\n  display_name: "utility-fixture" # Picker label\r\n  short_description: Utility fixture\r\n'
const blockDisplayPath = 'agents/openai.yml'
const blockDisplay =
  'interface:\r\n  display_name: &label >- # Keep the header\r\n    utility-fixture\r\n  short_description: *label\r\n  default_prompt: &prompt Use utility fixture\r\n  extra: *prompt\r\n'
const fixtureFiles = [
  { path: rootFile, encoding: 'utf-8', content: fixtureRoot },
  { path: supportingPath, encoding: 'base64', content: supportingBytes.toString('base64') },
  { path: displayPath, encoding: 'utf-8', content: authoredDisplay },
  { path: blockDisplayPath, encoding: 'utf-8', content: blockDisplay },
]

function mcpError(code: string) {
  return { code: -32602, data: { code } }
}

// Test-only verifier for a fixture bundle's paths, regular-file bytes and tree shape.
async function checksumOnDisk(directory: string) {
  const tree = await readdir(directory, { recursive: true, withFileTypes: true })
  const parents = new Set(tree.map(({ parentPath }) => parentPath))
  const files = tree.filter((entry) => {
    if (entry.isFile()) {
      return true
    }
    if (entry.isDirectory() && parents.has(join(entry.parentPath, entry.name))) {
      return false
    }
    throw new Error('Links, special files and empty directories invalidate the fixture tree.')
  })
  const records = await Promise.all(
    files.map(async (entry) => {
      const location = join(entry.parentPath, entry.name)
      const path = relative(directory, location).split(sep).join('/')
      const bytes = await readFile(location)
      const normalized =
        path === rootFile
          ? Buffer.from(
              bytes
                .toString('utf8')
                .replace(/^( {2}patchbay-sha256: ")[0-9a-f]{64}("\r?)$/m, `$1${'0'.repeat(64)}$2`),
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
  await using cleanup = new AsyncDisposableStack()
  const app = await personalInstallation(installation)
  cleanup.defer(app.close)
  const clientName = 'Local Skills Client'
  const client = await personalClient(installation.url, clientName)
  cleanup.defer(client.close)
  await app.claim(page)
  const resource = `${installation.url}/mcp`
  const tokens = await delegate(page, client, resource)
  const mcp = await connectMcp(resource, tokens.access_token)
  cleanup.defer(() => mcp.close())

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
    steps: expect.arrayContaining([
      expect.stringContaining('explicitly asks'),
      expect.stringContaining('artifact.path'),
      expect.stringContaining('SKILL_INSTALL_INCOMPATIBLE'),
    ]),
    checksum: expect.stringContaining('SHA-256'),
  })
  expect(result.content).toEqual([{ type: 'text', text: JSON.stringify(result.structuredContent) }])
  expect(workflow.steps.join('\n')).toContain('Contact only the selected Patchbay source')
  await expect(
    mcp.callTool({
      name: 'patchbay.call',
      arguments: { connectionId, toolId, definitionFingerprint, arguments: { extra: true } },
    }),
  ).rejects.toMatchObject(mcpError('INPUT_INVALID'))
})

test('authorized Clients in one Personal Workspace receive the same install bundle', async ({
  database,
  page,
  installation,
}) => {
  test.setTimeout(90_000)
  await using cleanup = new AsyncDisposableStack()
  const app = await personalInstallation(installation)
  cleanup.defer(app.close)
  await app.claim(page)
  const resource = `${installation.url}/mcp`
  const writerName = 'Skills Author'
  const writerClient = await personalClient(installation.url, writerName)
  cleanup.defer(writerClient.close)
  const writerTokens = await delegate(page, writerClient, resource)
  const writer = await connectMcp(resource, writerTokens.access_token)
  cleanup.defer(() => writer.close())
  await openSkillsAccess(page, installation.url, writerName)
  await changeSkillsAccess(page, 'Write')

  const create = await describeSkillTool(writer, 'skills.create')
  const supportingArchive = {
    path: 'references/archive.bin',
    encoding: 'base64',
    content: Buffer.alloc(141_950).toString('base64'),
  }
  const created = await callSkillTool(writer, create, {
    files: [...fixtureFiles, supportingArchive],
  })
  const { skillId, revision } = skillCreateOutputSchema.parse(created)
  await callSkillTool(writer, create, {
    files: [{ ...fixtureFiles[0], content: fixtureRoot.replace('utility-fixture', 'other-skill') }],
  })
  const pin = { skillId, revision, format: 'install-v1' }
  const get = await describeSkillTool(writer, 'skills.get')
  const list = await describeSkillTool(writer, 'skills.list')
  const original = await callSkillTool(writer, get, pin)
  const originalCatalog = await callSkillTool(writer, list)
  const firstPage = await callSkillTool(writer, list, { limit: 1 })
  const { installationId, scopeId } = skillListOutputSchema.parse(originalCatalog)
  const { nextCursor } = skillListOutputSchema.parse(firstPage)
  expect(nextCursor).toEqual(expect.any(String))
  expect(skillGetOutputSchema.parse(original).files).toContainEqual(supportingArchive)

  const readerName = 'Skills Sync Client'
  const readerClient = await personalClient(installation.url, readerName)
  cleanup.defer(readerClient.close)
  const readerTokens = await delegate(page, readerClient, resource)
  const reader = await connectMcp(resource, readerTokens.access_token)
  cleanup.defer(() => reader.close())
  await expect(callSkillTool(reader, get, pin)).rejects.toMatchObject(mcpError('TOOL_UNAVAILABLE'))

  await openSkillsAccess(page, installation.url, readerName)
  await changeSkillsAccess(page, 'Read')
  await expect(callSkillTool(reader, get, pin)).resolves.toEqual(original)
  await expect(callSkillTool(reader, list)).resolves.toEqual(originalCatalog)
  await expect(callSkillTool(reader, list, { limit: 1, cursor: nextCursor })).rejects.toMatchObject(
    mcpError('SKILL_CATALOG_CHANGED'),
  )

  const authorizationId = await database.query(
    "SELECT id FROM user_client_authorization WHERE label = 'Skills Author'",
  )
  expect(authorizationId).toMatch(/^[a-zA-Z0-9_-]+$/)
  const legacyScopeId = legacySkillScopeId(installationId, authorizationId, resource)

  await page.goto(`${installation.url}/clients`)
  await openClientAction(page, writerName, 'Revoke')
  await page.getByRole('button', { name: 'Confirm revocation' }).click()
  await expect(page.getByRole('alertdialog')).toBeHidden()
  const sync = await describeSkillTool(reader, 'skills.sync')
  const migration = await callSkillTool(reader, sync, {
    legacyScopeIds: [legacyScopeId, 'A'.repeat(43)],
  })
  expect(migration).toMatchObject({ legacyScopes: { scopeId, matchedScopeIds: [legacyScopeId] } })
  await expect(callSkillTool(reader, get, pin)).resolves.toEqual(original)
  await openSkillsAccess(page, installation.url, readerName)
  await changeSkillsAccess(page, 'No access')
  await expect(
    callSkillTool(reader, sync, { legacyScopeIds: [legacyScopeId] }),
  ).rejects.toMatchObject(mcpError('TOOL_UNAVAILABLE'))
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
  const prefix = page.getByRole('textbox', { name: 'Prefix', exact: true })
  const savePrefix = page.getByRole('button', { name: 'Save prefix' })
  const prefixInfo = page.getByRole('button', { name: 'About the skill prefix' })
  const prefixHelp = page.getByRole('dialog', { name: 'Skill prefix' })
  await prefixInfo.hover()
  await expect(prefixHelp).toContainText('pb-memories')
  await page.getByRole('heading', { name: 'utility-fixture' }).hover()
  await expect(prefixHelp).toBeHidden()
  await prefixInfo.focus()
  await page.keyboard.press('Enter')
  await expect(prefixHelp).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(prefixHelp).toBeHidden()
  await prefix.fill('PB')
  await expect(savePrefix).toBeDisabled()
  await prefix.fill('pb')
  await savePrefix.click()
  const tree = page.getByRole('navigation', { name: 'Skill library' })
  await expect(tree.getByRole('link', { name: 'pb-utility-fixture', exact: true })).toBeVisible()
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
  const expectedDisplay = authoredDisplay.replace('"utility-fixture"', '"pb-utility-fixture"')
  expect(files.find(({ path }) => path === displayPath)).toEqual({
    path: displayPath,
    encoding: 'utf-8',
    content: expectedDisplay,
  })
  expect(files.find(({ path }) => path === blockDisplayPath)?.content).toBe(
    'interface:\r\n  display_name: &label "pb-utility-fixture" # Keep the header\r\n  short_description: "utility-fixture"\r\n  default_prompt: &prompt Use utility fixture\r\n  extra: *prompt\r\n',
  )

  await page.goto(saved.dashboardUrl)
  const viewer = page.getByRole('region', { name: 'Read-only file viewer' })
  await expect(viewer.locator('code')).toContainText('  pb-utility-fixture')
  await expect(viewer.getByRole('button')).toHaveCount(0)
  await page.getByRole('button', { name: 'openai.yaml', exact: true }).click()
  await expect(viewer.locator('code')).toContainText('display_name: "pb-utility-fixture"')
  await prefix.fill('patchbay')
  await savePrefix.click()
  await expect(
    tree.getByRole('link', { name: 'patchbay-utility-fixture', exact: true }),
  ).toBeVisible()
  await expect(viewer.locator('code')).toContainText('display_name: "patchbay-utility-fixture"')
  const updatedInstall = await callSkillTool(mcp, get, installArgs)
  expect(updatedInstall).toMatchObject({
    localSyncName: 'patchbay-utility-fixture',
    files: expect.arrayContaining([
      expect.objectContaining({
        path: displayPath,
        content: expect.stringContaining('display_name: "patchbay-utility-fixture"'),
      }),
    ]),
  })
  await tree.getByRole('button', { name: rootFile, exact: true }).click()
  await expect(viewer.locator('code')).toContainText('  patchbay-utility-fixture')
  await prefix.clear()
  await savePrefix.click()
  await expect(tree.getByRole('link', { name: 'utility-fixture', exact: true })).toBeVisible()
  await expect(viewer.locator('code')).toContainText('  utility-fixture')
  await tree.getByRole('button', { name: 'openai.yaml', exact: true }).click()
  await expect(viewer.locator('code')).toContainText('display_name: "utility-fixture"')
  await expect(callSkillTool(mcp, get, installArgs)).resolves.toEqual(unprefixed)
  await prefix.fill('pb')
  await savePrefix.click()
  await tree.getByRole('button', { name: rootFile, exact: true }).click()
  await expect(viewer.locator('code')).toContainText('  pb-utility-fixture')
  await openSkillsAccess(page, installation.url, clientName)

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
  const checksumWithExtraFile = await checksumOnDisk(directory)
  expect(checksumWithExtraFile).not.toBe(expectedChecksum)
  await rm(extra)

  const link = join(directory, 'extra-link')
  await symlink(rootFile, link, 'file')
  await expect(checksumOnDisk(directory)).rejects.toThrow('invalidate the fixture tree')
  await rm(link)

  const emptyDirectory = join(directory, 'extra-directory')
  await mkdir(emptyDirectory)
  await expect(checksumOnDisk(directory)).rejects.toThrow('invalidate the fixture tree')
  await rmdir(emptyDirectory)

  await writeFile(join(directory, supportingPath), 'local edit')
  const checksumWithEditedFile = await checksumOnDisk(directory)
  expect(checksumWithEditedFile).not.toBe(expectedChecksum)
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
      ...fixtureFiles.slice(1),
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
  expect(renamedBundle.files.find(({ path }) => path === displayPath)?.content).toBe(
    authoredDisplay.replace('"utility-fixture"', '"pb-new-fixture"'),
  )
  expect(renamedBundle.files[0]?.content).toContain(`patchbay-skill: "${pinned.skillId}"`)
  expect(renamedBundle.files[0]?.content).toContain('patchbay-revision: "2"')
  expect(renamedBundle.files[0]?.content).not.toContain(expectedChecksum)

  const legacyFiles = [
    {
      ...fixtureFiles[0],
      content:
        '---\nname: new-fixture\ndescription: A previously valid skill.\nmetadata: legacy\n---\n',
    },
    fixtureFiles[2],
  ]
  const legacyResult = await callSkillTool(mcp, update, {
    ...pinned,
    revision: renamed.revision,
    files: legacyFiles,
  })
  const legacy = skillUpdateOutputSchema.parse(legacyResult)
  await page.goto(legacy.dashboardUrl)
  await expect(viewer.getByRole('heading', { name: rootFile })).toBeVisible()
  await expect(viewer.locator('code')).toContainText('name: pb-new-fixture')
  await expect(viewer.locator('code')).toContainText('metadata: legacy')
  await expect(viewer.getByRole('button')).toHaveCount(0)
  await openSkillsAccess(page, installation.url, clientName)

  await test.step('the complete catalog retains incompatible skills alongside installable ones', async () => {
    const compatible = []
    for (const [name, metadata] of [
      ['empty-metadata', 'metadata:'],
      ['null-metadata', 'metadata: null'],
    ]) {
      const authoredFiles = [
        {
          ...fixtureFiles[0],
          content: `---\nname: ${name}\ndescription: An installable skill.\n${metadata}\n---\n`,
        },
      ]
      const result = await callSkillTool(mcp, create, { files: authoredFiles })
      const skill = skillCreateOutputSchema.parse(result)
      compatible.push({ skill, authoredFiles, localSyncName: `pb-${name}` })
    }

    await changeSkillsAccess(page, 'Read')
    const revision = { skillId: legacy.skillId, revision: legacy.revision }
    const catalog = await callSkillTool(mcp, list)
    const expectedEntries = [
      { ...legacy, localSyncName: 'pb-new-fixture' },
      { ...longSkill, localSyncName: null },
      ...compatible.map(({ skill, localSyncName }) => ({ ...skill, localSyncName })),
    ].sort((a, b) => a.skillId.localeCompare(b.skillId))
    expect(catalog).toEqual({ ...binding, entries: expectedEntries, complete: true })

    await expect(
      callSkillTool(mcp, get, { ...revision, format: 'install-v1' }),
    ).rejects.toMatchObject({
      ...mcpError('SKILL_INSTALL_INCOMPATIBLE'),
      message: expect.stringContaining('YAML mapping'),
    })
    await expect(callSkillTool(mcp, get, revision)).resolves.toMatchObject({ files: legacyFiles })

    for (const { skill, authoredFiles, localSyncName } of compatible) {
      const pin = { skillId: skill.skillId, revision: skill.revision }
      const result = await callSkillTool(mcp, get, { ...pin, format: 'install-v1' })
      const bundle = skillGetOutputSchema.parse(result)
      expect(bundle).toMatchObject({ ...source, ...pin, localSyncName, format: 'install-v1' })
      expect(bundle.files[0]?.content).toContain(`  patchbay-scope: "${scopeId}"`)
      expect(bundle.files[0]?.content).toContain(`  patchbay-skill: "${pin.skillId}"`)
      await expect(callSkillTool(mcp, get, pin)).resolves.toMatchObject({ files: authoredFiles })
    }

    await expect(callSkillTool(mcp, list)).resolves.toEqual(catalog)
    await expect(
      callSkillTool(mcp, get, { ...revision, revision: renamed.revision, format: 'install-v1' }),
    ).rejects.toMatchObject(mcpError('SKILL_REVISION_CHANGED'))
    await changeSkillsAccess(page, 'No access')
    await expect(
      callSkillTool(mcp, get, { ...revision, format: 'install-v1' }),
    ).rejects.toMatchObject(mcpError('TOOL_UNAVAILABLE'))
  })

  await page.goto(legacy.dashboardUrl)
  const enabledSwitch = page.getByRole('switch', { name: 'Enabled or Disabled' })
  await enabledSwitch.click()
  await expect(enabledSwitch).not.toBeChecked()
  await expect(
    tree.getByRole('link', { name: 'pb-new-fixture Disabled', exact: true }),
  ).toBeVisible()
  await expect(viewer.locator('code')).toContainText('name: pb-new-fixture')
  await tree.getByRole('button', { name: 'openai.yaml', exact: true }).click()
  await expect(viewer.locator('code')).toContainText('display_name: "pb-new-fixture"')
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
