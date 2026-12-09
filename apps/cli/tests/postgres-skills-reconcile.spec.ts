import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rmdir,
  stat,
  symlink,
  unlink,
  writeFile,
} from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  skillCreateOutputSchema,
  skillGetOutputSchema,
  skillListOutputSchema,
  skillUpdateOutputSchema,
} from '@patchbay/contracts'
import type { Page } from '@playwright/test'
import { type createInstallation, expect } from './installation.js'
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
  skillFiles,
} from './skills-fixture.js'

async function skillSyncFixture(
  page: Page,
  installation: Awaited<ReturnType<typeof createInstallation>>,
  cleanup: AsyncDisposableStack,
) {
  await installation.advanceClock(0)
  const app = await personalInstallation(installation)
  cleanup.defer(app.close)
  const clientName = 'Skills Reconciliation Client'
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
  const update = await describeSkillTool(mcp, 'skills.update', 'mutating')
  const list = await describeSkillTool(mcp, 'skills.list')
  const get = await describeSkillTool(mcp, 'skills.get')
  const created = await callSkillTool(mcp, create, { files: skillFiles })
  const skill = skillCreateOutputSchema.parse(created)
  const home = join(installation.directory, 'home')
  await mkdir(home)
  const exchange = await mkdtemp(join(installation.directory, 'skills-input-'))
  const input = join(exchange, 'catalog.json')

  async function catalog(connection = mcp, sourceKey = 'codex:patchbay') {
    const listed = await callSkillTool(connection, list)
    const result = skillListOutputSchema.parse(listed)
    expect(result.complete).toBe(true)
    const bundles = []
    for (const { skillId, revision } of result.entries) {
      const bundle = await callSkillTool(connection, get, { skillId, revision })
      bundles.push(skillGetOutputSchema.parse(bundle))
    }
    return { sourceKey, pages: [{ requestCursor: null, result }], bundles }
  }

  async function sync(
    directory: string,
    sources: unknown[],
    options: string[] = [],
    nodeOptions = '',
  ) {
    await writeFile(input, JSON.stringify({ version: 1, sources }), { mode: 0o600 })
    return installation
      .launch(
        ['skills', 'sync', '--from', input, '--directory', directory, ...options],
        false,
        undefined,
        {
          HOME: home,
          NODE_OPTIONS: nodeOptions,
        },
      )
      .result()
  }

  return { mcp, tokens, resource, clientName, create, update, skill, catalog, sync }
}

test('a complete OAuth Skills catalog reconciles revisions of the same installed skill', async ({
  page,
  installation,
}) => {
  test.setTimeout(90_000)
  await using cleanup = new AsyncDisposableStack()
  const {
    mcp,
    tokens,
    resource,
    clientName,
    create,
    update,
    skill,
    catalog,
    sync: runSync,
  } = await skillSyncFixture(page, installation, cleanup)
  const directory = join(installation.directory, 'user-skills')
  const sync = (sources: unknown[], options?: string[]) => runSync(directory, sources, options)

  const firstCatalog = await catalog()
  const firstSync = await sync([firstCatalog])
  expect(firstSync.code, firstSync.stderr || firstSync.stdout).toBe(0)
  const localSkill = join(directory, 'memories-fixture')
  const original = await readFile(join(localSkill, 'SKILL.md'), 'utf8')
  expect(original).toContain('Keep this text.')
  const manifestPath = join(directory, '.patchbay-skills.json')
  const before = await readFile(manifestPath, 'utf8')

  const changedFiles = [
    {
      path: 'SKILL.md',
      encoding: 'utf-8',
      content:
        '---\nname: memories-fixture\ndescription: Save a fixture note.\n---\nKeep this revision.\n',
    },
    { path: 'notes/data.bin', encoding: 'base64', content: 'AP8NCg==' },
  ]
  const updated = await callSkillTool(mcp, update, {
    skillId: skill.skillId,
    revision: skill.revision,
    files: changedFiles,
  })
  const revision = skillUpdateOutputSchema.parse(updated)
  expect(revision).toMatchObject({ skillId: skill.skillId, revision: 2 })
  await test.step('the fixture declines the release-owned sync offer', async () => {
    for (const { description } of [create, update]) {
      expect(description).toMatch(/if you can run local sync/i)
      expect(description).toMatch(/offer to sync/i)
      expect(description).toMatch(/only if the User accepts/i)
    }
    await expect(
      callSkillTool(mcp, update, {
        skillId: skill.skillId,
        revision: skill.revision,
        files: changedFiles,
      }),
    ).rejects.toMatchObject({ data: { code: 'SKILL_REVISION_CHANGED' } })
    const unrefreshed = await readFile(join(localSkill, 'SKILL.md'), 'utf8')
    const saved = await readFile(manifestPath, 'utf8')
    expect(unrefreshed).toBe(original)
    expect(saved).toBe(before)
  })
  const changedCatalog = await catalog()
  const changedSync = await sync([changedCatalog])
  expect(changedSync.code, changedSync.stderr || changedSync.stdout).toBe(0)
  const installed = await readFile(join(localSkill, 'SKILL.md'), 'utf8')
  const supporting = await readFile(join(localSkill, 'notes/data.bin'))
  expect(installed).toContain('Keep this revision.')
  expect(supporting).toEqual(Buffer.from([0, 255, 13, 10]))
  await expect(readFile(join(localSkill, 'agents/openai.yaml'))).rejects.toMatchObject({
    code: 'ENOENT',
  })
  const manifest = await readFile(manifestPath, 'utf8')
  expect(JSON.parse(manifest).installed).toEqual([
    expect.objectContaining({ skillId: skill.skillId, revision: 2, path: 'memories-fixture' }),
  ])

  const setStatus = await describeSkillTool(mcp, 'skills.set_status', 'mutating')
  const identity = {
    skillId: skill.skillId,
    installationId: changedCatalog.bundles[0]?.installationId,
  }
  const renamedFiles = changedFiles.map((file) => {
    return {
      ...file,
      content: file.content.replace('name: memories-fixture', 'name: refreshed-fixture'),
    }
  })
  const renamedPath = join(directory, 'pb-refreshed-fixture')
  const renamedFile = join(renamedPath, 'SKILL.md')
  const handwritten = 'Handwritten local skill\n'

  await test.step('a rename preserves locally edited and occupied paths until both are safe', async () => {
    await callSkillTool(mcp, update, { skillId: skill.skillId, revision: 2, files: renamedFiles })
    await page.goto(skill.dashboardUrl)
    const prefix = page.getByRole('textbox', { name: 'Local sync prefix' })
    await prefix.fill('pb')
    await page.getByRole('button', { name: 'Save prefix' }).click()
    await expect(page.getByText('pb-refreshed-fixture', { exact: true })).toBeVisible()
    const renamed = await catalog()
    expect(renamed.bundles).toMatchObject([{ ...identity, name: 'refreshed-fixture', revision: 3 }])
    await mkdir(renamedPath)
    await writeFile(renamedFile, handwritten)
    const editedPath = join(localSkill, 'notes/data.bin')
    await writeFile(editedPath, 'local edit')
    const edited = await sync([renamed])
    expect(edited.code).toBe(1)
    expect(JSON.parse(edited.stdout).conflicts).toMatchObject([{ path: 'memories-fixture' }])
    const preservedSupporting = await readFile(editedPath, 'utf8')
    const editedManifest = await readFile(manifestPath, 'utf8')
    expect(preservedSupporting).toBe('local edit')
    expect(JSON.parse(editedManifest).installed).toEqual(JSON.parse(manifest).installed)
    await writeFile(editedPath, supporting)

    const occupied = await sync([renamed])
    expect(occupied.code).toBe(1)
    expect(JSON.parse(occupied.stdout).conflicts).toMatchObject([{ path: 'pb-refreshed-fixture' }])
    const occupiedFile = await readFile(renamedFile, 'utf8')
    expect(occupiedFile).toBe(handwritten)
    const localEntries = await readdir(localSkill)
    expect(localEntries.sort()).toEqual(['SKILL.md', 'notes'])
    await unlink(renamedFile)
    await rmdir(renamedPath)

    const renamedSync = await sync([renamed])
    expect(renamedSync.code, renamedSync.stderr || renamedSync.stdout).toBe(0)
    await expect(stat(localSkill)).rejects.toMatchObject({ code: 'ENOENT' })
    const loaderName = await readFile(renamedFile, 'utf8')
    expect(loaderName).toContain('name: pb-refreshed-fixture')
    const renamedManifest = await readFile(manifestPath, 'utf8')
    expect(JSON.parse(renamedManifest).installed).toMatchObject([
      { ...identity, path: 'pb-refreshed-fixture', revision: 3 },
    ])
  })

  await test.step('an omitted, unavailable, incomplete or expired source retains its last contribution', async () => {
    const last = await catalog()
    const snapshots = () =>
      Promise.all(
        [manifestPath, renamedFile].map(async (path) => {
          const info = await stat(path)
          const contents = await readFile(path, 'utf8')
          return { mtime: info.mtimeMs, contents }
        }),
      )
    const saved = await snapshots()
    const omitted = await sync([])
    expect(omitted.code).toBe(0)
    await openSkillsAccess(page, installation.url, clientName)
    await changeSkillsAccess(page, 'No access')
    await expect(catalog()).rejects.toMatchObject({ data: { code: 'TOOL_UNAVAILABLE' } })
    const unavailable = { sourceKey: last.sourceKey, unavailable: true }
    const incomplete = { ...last, bundles: [] }
    for (const attempt of [unavailable, incomplete]) {
      const refused = await sync([attempt])
      expect(refused.code, refused.stderr).toBe(1)
      expect(JSON.parse(refused.stdout).unavailable).toMatchObject([{ sourceKey: last.sourceKey }])
    }
    await changeSkillsAccess(page, 'Write')
    await installation.advanceClock(tokens.expires_in * 1000 + 1_000)
    const expired = await fetch(resource, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${tokens.access_token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    })
    expect(expired.status).toBe(401)
    const expiredSync = await sync([unavailable])
    expect(expiredSync.code, expiredSync.stderr).toBe(1)
    await installation.advanceClock(-(tokens.expires_in * 1000 + 1_000))
    const same = await sync([last])
    expect(same.code, same.stderr || same.stdout).toBe(0)
    const after = await snapshots()
    expect(after).toEqual(saved)
  })

  const alternateName = 'Alternate Skills Client'
  const alternateClient = await personalClient(installation.url, alternateName)
  cleanup.defer(alternateClient.close)
  const alternateTokens = await delegate(page, alternateClient, resource)
  const alternate = await connectMcp(resource, alternateTokens.access_token)
  cleanup.defer(() => alternate.close())
  await openSkillsAccess(page, installation.url, alternateName)
  await changeSkillsAccess(page, 'Read')

  await test.step('complete authorized empty catalogs withdraw disabled and deleted copies', async () => {
    await callSkillTool(mcp, setStatus, { skillId: skill.skillId, revision: 3, enabled: false })
    const disabled = await catalog()
    expect(disabled.bundles).toEqual([])

    const supportingPath = join(renamedPath, 'notes/data.bin')
    await writeFile(supportingPath, 'local edit before withdrawal')
    const edited = await sync([disabled])
    expect(edited.code, edited.stderr).toBe(1)
    const owned = await readFile(manifestPath, 'utf8')
    expect(JSON.parse(owned)).toMatchObject({
      installed: [{ ...identity, revision: 3 }],
      sources: [{ sourceKey: disabled.sourceKey, entries: [] }],
    })
    const preservedSupporting = await readFile(supportingPath, 'utf8')
    expect(preservedSupporting).toBe('local edit before withdrawal')
    await writeFile(supportingPath, supporting)

    const differentScope = await catalog(alternate, 'codex:alternate')
    expect(differentScope.bundles).toEqual([])
    const unavailable = { sourceKey: disabled.sourceKey, unavailable: true }
    const retained = await sync([unavailable, differentScope])
    expect(retained.code, retained.stderr).toBe(1)
    expect(JSON.parse(retained.stdout).removed).toEqual([])
    const retainedBytes = await readFile(supportingPath)
    expect(retainedBytes).toEqual(supporting)
    const removedAlt = await sync([], ['--remove-source', differentScope.sourceKey])
    expect(removedAlt.code, removedAlt.stderr || removedAlt.stdout).toBe(0)
    const withdrawn = await sync([disabled])
    expect(withdrawn.code, withdrawn.stderr || withdrawn.stdout).toBe(0)
    expect(JSON.parse(withdrawn.stdout).removed).toMatchObject([{ ...identity, revision: 3 }])
    await expect(stat(renamedPath)).rejects.toMatchObject({ code: 'ENOENT' })
    await callSkillTool(mcp, setStatus, { skillId: skill.skillId, revision: 4, enabled: true })
    const reenabled = await catalog()
    const returned = await sync([reenabled])
    expect(returned.code, returned.stderr || returned.stdout).toBe(0)
    expect(JSON.parse(returned.stdout).installed).toMatchObject([{ ...identity, revision: 5 }])

    await page.goto(skill.dashboardUrl)
    const enabled = page.getByRole('switch', { name: 'Enabled' })
    await enabled.click()
    await expect(enabled).toHaveAttribute('aria-checked', 'false')
    await page.getByRole('button', { name: 'Skill actions', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Delete…' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete skill' }).click()
    await expect(page).toHaveURL(`${installation.url}/skills?status=disabled`)
    const deleted = await catalog()
    expect(deleted.bundles).toEqual([])
    const removed = await sync([deleted])
    expect(removed.code, removed.stderr || removed.stdout).toBe(0)
    await expect(stat(renamedPath)).rejects.toMatchObject({ code: 'ENOENT' })
    const finalManifest = await readFile(manifestPath, 'utf8')
    expect(JSON.parse(finalManifest)).toMatchObject({ installed: [], sources: [{ entries: [] }] })
  })

  await test.step('source removal and rebinding require explicit authority', async () => {
    const saved = await callSkillTool(mcp, create, { files: skillFiles })
    const replacement = skillCreateOutputSchema.parse(saved)
    const primary = await catalog()
    const primarySync = await sync([primary])
    expect(primarySync.code, primarySync.stderr || primarySync.stdout).toBe(0)
    const primaryPath = join(directory, 'pb-memories-fixture', 'SKILL.md')

    const changedAuthority = await catalog(alternate)
    expect(changedAuthority.bundles[0]?.scopeId).not.toBe(primary.bundles[0]?.scopeId)
    const rejected = await sync([changedAuthority])
    expect(rejected.code, rejected.stderr).toBe(1)
    const retained = await readFile(manifestPath, 'utf8')
    expect(JSON.parse(retained).sources).toMatchObject([{ scopeId: primary.bundles[0]?.scopeId }])

    const rebound = await sync([changedAuthority], ['--rebind-source', primary.sourceKey])
    expect(rebound.code, rebound.stderr || rebound.stdout).toBe(0)
    const reboundManifest = await readFile(manifestPath, 'utf8')
    expect(JSON.parse(reboundManifest)).toMatchObject({
      installed: [{ skillId: replacement.skillId }],
      sources: [{ scopeId: changedAuthority.bundles[0]?.scopeId }],
    })

    const otherKey = 'codex:another-entry'
    const sameSkill = await catalog(mcp, otherKey)
    const withBoth = await sync([sameSkill])
    expect(withBoth.code, withBoth.stderr || withBoth.stdout).toBe(0)
    const stillContributed = await sync([], ['--remove-source', primary.sourceKey])
    expect(stillContributed.code, stillContributed.stderr).toBe(0)
    const loader = await readFile(primaryPath, 'utf8')
    expect(loader).toContain('name: pb-memories-fixture')
    const noSources = await sync([], ['--remove-source', otherKey])
    expect(noSources.code, noSources.stderr).toBe(0)
    await expect(stat(primaryPath)).rejects.toMatchObject({ code: 'ENOENT' })

    const restored = await sync([primary])
    expect(restored.code, restored.stderr || restored.stdout).toBe(0)
    await writeFile(primaryPath, 'Edited before rebinding\n')
    await callSkillTool(mcp, setStatus, {
      skillId: replacement.skillId,
      revision: replacement.revision,
      enabled: false,
    })
    const newEmpty = await catalog(alternate)
    expect(newEmpty.bundles).toEqual([])
    const edited = await sync([newEmpty], ['--rebind-source', primary.sourceKey])
    expect(edited.code, edited.stderr).toBe(1)
    expect(JSON.parse(edited.stdout).conflicts).toMatchObject([{ skillId: replacement.skillId }])
    const reboundBeforeCleanup = await readFile(manifestPath, 'utf8')
    expect(JSON.parse(reboundBeforeCleanup).sources).toMatchObject([
      { scopeId: newEmpty.pages[0]?.result.scopeId },
    ])
    await writeFile(primaryPath, loader)
    const withoutConfirmation = await sync([newEmpty])
    expect(withoutConfirmation.code, withoutConfirmation.stderr).toBe(0)
    const preserved = await readFile(primaryPath, 'utf8')
    expect(preserved).toBe(loader)
    const confirmed = await sync([newEmpty], ['--rebind-source', primary.sourceKey])
    expect(confirmed.code, confirmed.stderr || confirmed.stdout).toBe(0)
    await expect(stat(primaryPath)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  await test.step('a managed rename can use a destination another rename vacates', async () => {
    function namedFiles(name: string) {
      return skillFiles.map((file) => {
        return { ...file, content: file.content.replace('name: memories-fixture', `name: ${name}`) }
      })
    }
    await callSkillTool(mcp, create, { files: namedFiles('chain-one') })
    await callSkillTool(mcp, create, { files: namedFiles('chain-two') })
    const chained = await catalog(alternate)
    const initialized = await sync([chained])
    expect(initialized.code, initialized.stderr || initialized.stdout).toBe(0)
    const [receiver, vacating] = chained.bundles
    expect(receiver).toBeDefined()
    expect(vacating).toBeDefined()
    if (!receiver || !vacating) {
      throw new Error('Expected two catalog entries for chained renames.')
    }

    await callSkillTool(mcp, update, {
      skillId: vacating.skillId,
      revision: vacating.revision,
      files: namedFiles('chain-end'),
    })
    await callSkillTool(mcp, update, {
      skillId: receiver.skillId,
      revision: receiver.revision,
      files: namedFiles(vacating.name),
    })
    const moved = await catalog(alternate)
    const reconciled = await sync([moved])
    expect(reconciled.code, reconciled.stderr || reconciled.stdout).toBe(0)
    expect(JSON.parse(reconciled.stdout).installed).toMatchObject([
      { skillId: vacating.skillId, path: 'pb-chain-end' },
      { skillId: receiver.skillId, path: `pb-${vacating.name}` },
    ])
    await expect(stat(join(directory, `pb-${receiver.name}`))).rejects.toMatchObject({
      code: 'ENOENT',
    })
  })
})

test('a later CLI sync recovers a killed rename and preserves conflicting local observations', async ({
  page,
  installation,
}) => {
  test.setTimeout(90_000)
  await using cleanup = new AsyncDisposableStack()
  const { mcp, create, update, skill, catalog, sync } = await skillSyncFixture(
    page,
    installation,
    cleanup,
  )
  const before = await catalog()
  const oldName = 'memories-fixture'
  const newName = 'recovered-fixture'
  const oldFile = join(oldName, 'SKILL.md')
  const newFile = join(newName, 'SKILL.md')
  const manifestName = '.patchbay-skills.json'
  const journalName = '.patchbay-skills-pending.json'
  const applied = join(installation.directory, 'applied')
  const resumable = join(installation.directory, 'resumable')
  const conflicting = join(installation.directory, 'conflicting')
  const committed = join(installation.directory, 'committed')
  const replacedParent = join(installation.directory, 'replaced-parent')
  const pendingLock = join(installation.directory, 'pending-lock')
  const superseded = join(installation.directory, 'superseded')
  const withdrawn = join(installation.directory, 'withdrawn')
  const staged = join(installation.directory, 'staged')
  const removedSource = join(installation.directory, 'removed-source')
  for (const root of [
    applied,
    resumable,
    conflicting,
    committed,
    replacedParent,
    pendingLock,
    superseded,
    withdrawn,
    staged,
    removedSource,
  ]) {
    const initialized = await sync(root, [before])
    expect(initialized.code, initialized.stderr || initialized.stdout).toBe(0)
  }

  const files = skillFiles.map((file) => {
    return {
      ...file,
      content: file.content.replace('name: memories-fixture', 'name: recovered-fixture'),
    }
  })
  await callSkillTool(mcp, update, { skillId: skill.skillId, revision: skill.revision, files })
  const after = await catalog()
  const unavailable = { sourceKey: before.sourceKey, unavailable: true }

  async function crash(
    root: string,
    when:
      | 'files-published'
      | 'old-path-retired'
      | 'manifest-published'
      | 'lock-published'
      | 'journal-published'
      | 'restoring-support',
    source = after,
  ) {
    const file = join(installation.directory, `${when}.mjs`)
    await writeFile(
      file,
      `
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
const rename = fs.renameSync
const link = fs.linkSync
fs.linkSync = (from, to) => {
  const result = link(from, to)
  if ((${JSON.stringify(when)} === 'lock-published' && to === '.patchbay-skills.lock') ||
      (${JSON.stringify(when)} === 'journal-published' && to === ${JSON.stringify(journalName)}) ||
      (${JSON.stringify(when)} === 'restoring-support' && to === 'openai.yaml')) {
    process.kill(process.pid, 'SIGKILL')
  }
  return result
}
fs.renameSync = (from, to) => {
  const touchesManifest = to === ${JSON.stringify(manifestName)}
  if (${JSON.stringify(when)} === 'files-published' && touchesManifest) {
    process.kill(process.pid, 'SIGKILL')
  }
  const result = rename(from, to)
  if ((${JSON.stringify(when)} === 'old-path-retired' && from === ${JSON.stringify(oldName)}) ||
      (${JSON.stringify(when)} === 'manifest-published' && touchesManifest)) {
    process.kill(process.pid, 'SIGKILL')
  }
  return result
}
syncBuiltinESMExports()
`,
    )
    const killed = await sync(root, [source], [], `--import ${pathToFileURL(file).href}`)
    expect(killed.signal, killed.stderr || killed.stdout).toBe('SIGKILL')
    const lock = await lstat(join(root, '.patchbay-skills.lock'))
    expect(lock.isFile()).toBe(true)
  }

  await crash(superseded, 'old-path-retired')
  await crash(withdrawn, 'old-path-retired')
  await crash(staged, 'journal-published')
  await crash(removedSource, 'old-path-retired')

  async function expectRecovered(root: string, extra?: string) {
    const ownership = await readFile(join(root, manifestName), 'utf8')
    expect(JSON.parse(ownership).installed).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ skillId: skill.skillId, revision: 2, path: newName }),
      ]),
    )
    const files = await readdir(root)
    expect(files.sort()).toEqual([manifestName, newName, ...(extra ? [extra] : [])].sort())
    const supportingFile = await readFile(join(root, newName, 'agents/openai.yaml'), 'utf8')
    expect(supportingFile).toBe('interface:\n  display_name: Fixture memories\n')
  }

  await test.step('the applied rename commits ownership without rewriting the bundle', async () => {
    const path = join(applied, newFile)
    const previous = await readFile(join(applied, manifestName), 'utf8')
    await crash(applied, 'files-published')
    await expect(stat(join(applied, oldFile))).rejects.toMatchObject({ code: 'ENOENT' })
    const published = await stat(path)
    const uncommitted = await readFile(join(applied, manifestName), 'utf8')
    expect(uncommitted).toBe(previous)
    const recovered = await sync(applied, [after])
    expect(recovered.code, recovered.stderr || recovered.stdout).toBe(0)
    const recoveredFile = await stat(path)
    expect(recoveredFile.mtimeMs).toBe(published.mtimeMs)
    await expectRecovered(applied)
  })

  await test.step('a half-applied rename needs matching fresh catalog evidence to resume', async () => {
    const previous = await readFile(join(resumable, manifestName), 'utf8')
    await crash(resumable, 'old-path-retired')
    const missing = await sync(resumable, [unavailable])
    expect(missing.code, missing.stderr).toBe(1)
    expect(missing.stderr).toContain('SKILL_SYNC_PENDING')
    await expect(stat(join(resumable, newFile))).rejects.toMatchObject({ code: 'ENOENT' })
    const uncommitted = await readFile(join(resumable, manifestName), 'utf8')
    expect(uncommitted).toBe(previous)
    const extra = 'unrelated-fixture'
    const extraFiles = skillFiles.map((file) => {
      return { ...file, content: file.content.replace('name: memories-fixture', `name: ${extra}`) }
    })
    const created = await callSkillTool(mcp, create, { files: extraFiles })
    const extraSkill = skillCreateOutputSchema.parse(created)
    const refreshed = await catalog()
    const recovered = await sync(resumable, [refreshed])
    expect(recovered.code, recovered.stderr || recovered.stdout).toBe(0)
    await expectRecovered(resumable, extra)
    const setStatus = await describeSkillTool(mcp, 'skills.set_status', 'mutating')
    await callSkillTool(mcp, setStatus, {
      skillId: extraSkill.skillId,
      revision: extraSkill.revision,
      enabled: false,
    })
  })

  await test.step('death immediately after the exclusive lock claim leaves a recoverable owner', async () => {
    const current = await catalog()
    await crash(pendingLock, 'lock-published', current)
    const recovered = await sync(pendingLock, [current])
    expect(recovered.code, recovered.stderr || recovered.stdout).toBe(0)
    await expectRecovered(pendingLock)
  })

  await test.step('the committed rename cleans up without rewriting the manifest', async () => {
    await crash(committed, 'manifest-published')
    const path = join(committed, manifestName)
    const published = await stat(path)
    const recovered = await sync(committed, [after])
    expect(recovered.code, recovered.stderr || recovered.stdout).toBe(0)
    const recoveredFile = await stat(path)
    expect(recoveredFile.mtimeMs).toBe(published.mtimeMs)
    await expectRecovered(committed)
  })

  await test.step('pending evidence cannot adopt an occupied path or traverse unchecked paths', async () => {
    await crash(conflicting, 'old-path-retired')
    const outside = join(installation.directory, 'outside-skills')
    const link = join(conflicting, newName)
    const note = join(outside, 'SKILL.md')
    await mkdir(outside)
    await writeFile(note, 'Outside the selected root')
    await symlink(outside, link, 'dir')
    const journalPath = join(conflicting, journalName)
    const pending = await readFile(journalPath, 'utf8')
    const conflict = await sync(conflicting, [after])
    expect(conflict.code, conflict.stderr).toBe(1)
    expect(conflict.stderr).toContain('SKILL_SYNC_PENDING_CONFLICT')
    const preservedLink = await lstat(link)
    const preservedNote = await readFile(note, 'utf8')
    const preservedJournal = await readFile(journalPath, 'utf8')
    expect(preservedLink.isSymbolicLink()).toBe(true)
    expect(preservedNote).toBe('Outside the selected root')
    expect(preservedJournal).toBe(pending)
    const unsafe = pending.replaceAll('agents/openai.yaml', '../outside-skills/SKILL.md')
    expect(unsafe).not.toBe(pending)
    await writeFile(journalPath, unsafe)
    const rejected = await sync(conflicting, [after])
    expect(rejected.code, rejected.stderr).toBe(1)
    expect(rejected.stderr).toContain('pending Skills evidence is invalid')
    const finalNote = await readFile(note, 'utf8')
    expect(finalNote).toBe(preservedNote)

    const manifestPath = join(conflicting, manifestName)
    const ownership = await readFile(manifestPath, 'utf8')
    const unsafeManifest = ownership.replaceAll('agents/openai.yaml', '../outside-skills/SKILL.md')
    expect(unsafeManifest).not.toBe(ownership)
    await writeFile(manifestPath, unsafeManifest)
    const invalidOwnership = await sync(conflicting, [after])
    expect(invalidOwnership.code, invalidOwnership.stderr).toBe(1)
    expect(invalidOwnership.stderr).toContain('The Skills manifest is invalid')
  })

  await test.step('a supporting path replacement during publication leaves the symlink target alone', async () => {
    const outside = join(installation.directory, 'outside-publication')
    const parent = join(replacedParent, newName, 'agents')
    const preload = join(installation.directory, 'replace-publishing-directory.mjs')
    await mkdir(outside)
    await writeFile(
      preload,
      `
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
const publish = fs.linkSync
const parent = ${JSON.stringify(parent)}
fs.linkSync = (from, to) => {
  if (to === 'openai.yaml' && process.cwd() === parent) {
    fs.renameSync(parent, parent + '-moved')
    fs.symlinkSync(${JSON.stringify(outside)}, parent, 'dir')
  }
  return publish(from, to)
}
syncBuiltinESMExports()
`,
    )
    const oldManifest = await readFile(join(replacedParent, manifestName), 'utf8')
    const contested = await sync(
      replacedParent,
      [after],
      [],
      `--import ${pathToFileURL(preload).href}`,
    )
    expect(contested.code, contested.stderr).toBe(1)
    const symlink = await lstat(parent)
    const outsideFiles = await readdir(outside)
    const retained = await readFile(join(replacedParent, manifestName), 'utf8')
    expect(symlink.isSymbolicLink()).toBe(true)
    expect(outsideFiles).toEqual([])
    expect(retained).toBe(oldManifest)
  })

  await test.step('identical file bytes still need fresh authority to commit a revision', async () => {
    const path = join(applied, manifestName)
    const unchanged = await readFile(path, 'utf8')
    const setStatus = await describeSkillTool(mcp, 'skills.set_status', 'mutating')
    await callSkillTool(mcp, setStatus, { skillId: skill.skillId, revision: 2, enabled: false })
    await callSkillTool(mcp, setStatus, { skillId: skill.skillId, revision: 3, enabled: true })
    const later = await catalog()
    await crash(applied, 'files-published', later)
    const refused = await sync(applied, [unavailable])
    expect(refused.code, refused.stderr).toBe(1)
    expect(refused.stderr).toContain('SKILL_SYNC_PENDING')
    const uncommitted = await readFile(path, 'utf8')
    expect(uncommitted).toBe(unchanged)
    const recovered = await sync(applied, [later])
    expect(recovered.code, recovered.stderr || recovered.stdout).toBe(0)
    const committed = await readFile(path, 'utf8')
    expect(JSON.parse(committed).installed).toMatchObject([{ skillId: skill.skillId, revision: 4 }])
  })

  await test.step('an unrecognized empty destination lock stays in place', async () => {
    const lockPath = join(applied, '.patchbay-skills.lock')
    await mkdir(lockPath)
    const existing = await stat(lockPath)
    const blocked = await sync(applied, [after])
    expect(blocked.code, blocked.stderr).toBe(1)
    expect(blocked.stderr).toContain('SKILL_SYNC_LOCKED')
    const preserved = await stat(lockPath)
    expect(preserved.ino).toBe(existing.ino)
  })

  await test.step('a complete catalog can supersede an interrupted rename', async () => {
    await expect(stat(join(superseded, oldFile))).rejects.toMatchObject({ code: 'ENOENT' })
    const newestName = 'newest-fixture'
    const edited = files.map((file) => {
      return { ...file, content: file.content.replace(newName, newestName) }
    })
    await callSkillTool(mcp, update, { skillId: skill.skillId, revision: 4, files: edited })
    const refreshed = await catalog()
    await crash(superseded, 'restoring-support', refreshed)
    for (const root of [superseded, staged]) {
      const recovered = await sync(root, [refreshed])
      expect(recovered.code, recovered.stderr || recovered.stdout).toBe(0)
      expect((await readdir(root)).sort()).toEqual([manifestName, newestName].sort())
      const ownership = await readFile(join(root, manifestName), 'utf8')
      expect(JSON.parse(ownership).installed).toMatchObject([
        { skillId: skill.skillId, revision: 5, path: newestName },
      ])
    }
    const setStatus = await describeSkillTool(mcp, 'skills.set_status', 'mutating')
    await callSkillTool(mcp, setStatus, { skillId: skill.skillId, revision: 5, enabled: false })
    const empty = await catalog()
    const removed = await sync(withdrawn, [empty])
    expect(removed.code, removed.stderr || removed.stdout).toBe(0)
    expect(await readdir(withdrawn)).toEqual([manifestName])
    const confirmedRemoval = await sync(removedSource, [], ['--remove-source', before.sourceKey])
    expect(confirmedRemoval.code, confirmedRemoval.stderr || confirmedRemoval.stdout).toBe(0)
    expect(await readdir(removedSource)).toEqual([manifestName])
  })
})

test('OAuth renames can swap unchanged managed destinations as one recoverable change', async ({
  page,
  installation,
}) => {
  test.setTimeout(90_000)
  await using cleanup = new AsyncDisposableStack()
  const { mcp, create, update, skill, catalog, sync } = await skillSyncFixture(
    page,
    installation,
    cleanup,
  )

  function namedFiles(name: string, marker: string) {
    return skillFiles.map((file) => {
      const content =
        file.path === 'SKILL.md'
          ? file.content.replace('name: memories-fixture', `name: ${name}`)
          : marker
      return { ...file, content }
    })
  }

  const otherName = 'swap-fixture'
  const created = await callSkillTool(mcp, create, {
    files: namedFiles(otherName, 'Other bundle\n'),
  })
  const other = skillCreateOutputSchema.parse(created)
  const before = await catalog()
  const normal = join(installation.directory, 'swap')
  const interrupted = join(installation.directory, 'interrupted-swap')
  const changed = join(installation.directory, 'changed-swap')
  const edited = join(installation.directory, 'edited-swap')
  const preparing = join(installation.directory, 'preparing-swap')
  const manifestName = '.patchbay-skills.json'
  for (const root of [normal, interrupted, changed, edited, preparing]) {
    const initialized = await sync(root, [before])
    expect(initialized.code, initialized.stderr || initialized.stdout).toBe(0)
  }

  await callSkillTool(mcp, update, {
    skillId: skill.skillId,
    revision: 1,
    files: namedFiles('intermediate-fixture', 'Original bundle\n'),
  })
  await callSkillTool(mcp, update, {
    skillId: other.skillId,
    revision: 1,
    files: namedFiles(skill.name, 'Other bundle\n'),
  })
  await callSkillTool(mcp, update, {
    skillId: skill.skillId,
    revision: 2,
    files: namedFiles(other.name, 'Original bundle\n'),
  })
  const swapped = await catalog()

  async function expectSwap(root: string) {
    expect((await readdir(root)).sort()).toEqual([manifestName, skill.name, other.name].sort())
    const ownership = await readFile(join(root, manifestName), 'utf8')
    expect(JSON.parse(ownership).installed).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ skillId: skill.skillId, revision: 3, path: other.name }),
        expect.objectContaining({ skillId: other.skillId, revision: 2, path: skill.name }),
      ]),
    )
    expect(await readFile(join(root, skill.name, 'agents/openai.yaml'), 'utf8')).toBe(
      'Other bundle\n',
    )
    expect(await readFile(join(root, other.name, 'agents/openai.yaml'), 'utf8')).toBe(
      'Original bundle\n',
    )
  }

  const result = await sync(normal, [swapped])
  expect(result.code, result.stderr || result.stdout).toBe(0)
  await expectSwap(normal)

  const editedPath = join(edited, skill.name, 'agents/openai.yaml')
  await writeFile(editedPath, 'Edited locally\n')
  const blocked = await sync(edited, [swapped])
  expect(blocked.code, blocked.stderr || blocked.stdout).toBe(1)
  expect(await readFile(editedPath, 'utf8')).toBe('Edited locally\n')
  expect(await readFile(join(edited, other.name, 'agents/openai.yaml'), 'utf8')).toBe(
    'Other bundle\n',
  )

  await test.step('the next sync can finish a swap after only one new destination was published', async () => {
    const preload = join(installation.directory, 'interrupt-swap.mjs')
    await writeFile(
      preload,
      `
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
const link = fs.linkSync
fs.linkSync = (from, to) => {
  const result = link(from, to)
  if (to === 'SKILL.md') {
    process.kill(process.pid, 'SIGKILL')
  }
  return result
}
syncBuiltinESMExports()
`,
    )
    const previous = await readFile(join(interrupted, manifestName), 'utf8')
    const killed = await sync(interrupted, [swapped], [], `--import ${pathToFileURL(preload).href}`)
    expect(killed.signal, killed.stderr || killed.stdout).toBe('SIGKILL')
    expect(await readFile(join(interrupted, manifestName), 'utf8')).toBe(previous)
    const unavailable = await sync(interrupted, [
      { sourceKey: before.sourceKey, unavailable: true },
    ])
    expect(unavailable.stderr).toContain('SKILL_SYNC_PENDING')
    const recovered = await sync(interrupted, [swapped])
    expect(recovered.code, recovered.stderr || recovered.stdout).toBe(0)
    await expectSwap(interrupted)
  })

  const interruptLink = join(installation.directory, 'interrupt-supporting-file.mjs')
  await writeFile(
    interruptLink,
    `
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
const link = fs.linkSync
fs.linkSync = (from, to) => {
  const result = link(from, to)
  if (to === 'openai.yaml') {
    process.kill(process.pid, 'SIGKILL')
  }
  return result
}
syncBuiltinESMExports()
`,
  )
  const interruption = `--import ${pathToFileURL(interruptLink).href}`
  const partiallyPublished = await sync(changed, [swapped], [], interruption)
  expect(partiallyPublished.signal, partiallyPublished.stderr || partiallyPublished.stdout).toBe(
    'SIGKILL',
  )

  await test.step('an interruption during staging leaves the previous installed set intact', async () => {
    const preload = join(installation.directory, 'interrupt-staging.mjs')
    await writeFile(
      preload,
      `
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
const write = fs.writeFileSync
fs.writeFileSync = (file, bytes, ...rest) => {
  const result = write(file, bytes, ...rest)
  if (Buffer.isBuffer(bytes) && bytes.toString().startsWith('Other bundle')) {
    process.kill(process.pid, 'SIGKILL')
  }
  return result
}
syncBuiltinESMExports()
`,
    )
    const previous = await readFile(join(preparing, manifestName), 'utf8')
    const killed = await sync(preparing, [swapped], [], `--import ${pathToFileURL(preload).href}`)
    expect(killed.signal, killed.stderr || killed.stdout).toBe('SIGKILL')
    expect(await readFile(join(preparing, manifestName), 'utf8')).toBe(previous)
    expect(await readFile(join(preparing, other.name, 'agents/openai.yaml'), 'utf8')).toBe(
      'Other bundle\n',
    )
    const recovered = await sync(preparing, [swapped])
    expect(recovered.code, recovered.stderr || recovered.stdout).toBe(0)
    await expectSwap(preparing)
  })

  await test.step('a changed catalog can undo partial publication and finish the newly ordered renames', async () => {
    const currentName = 'final-fixture'
    await callSkillTool(mcp, update, {
      skillId: skill.skillId,
      revision: 3,
      files: namedFiles(currentName, 'Newest bundle\n'),
    })
    const current = await catalog()
    const stoppedDuringRestore = await sync(changed, [current], [], interruption)
    expect(
      stoppedDuringRestore.signal,
      stoppedDuringRestore.stderr || stoppedDuringRestore.stdout,
    ).toBe('SIGKILL')
    const recovered = await sync(changed, [current])
    expect(recovered.code, recovered.stderr || recovered.stdout).toBe(0)
    expect((await readdir(changed)).sort()).toEqual([manifestName, skill.name, currentName].sort())
    const first = await readFile(join(changed, currentName, 'agents/openai.yaml'), 'utf8')
    const second = await readFile(join(changed, skill.name, 'agents/openai.yaml'), 'utf8')
    expect(first).toBe('Newest bundle\n')
    expect(second).toBe('Other bundle\n')
    const ownership = await readFile(join(changed, manifestName), 'utf8')
    expect(JSON.parse(ownership).installed).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ skillId: skill.skillId, revision: 4, path: currentName }),
        expect.objectContaining({ skillId: other.skillId, revision: 2, path: skill.name }),
      ]),
    )
  })
})
