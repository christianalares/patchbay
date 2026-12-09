import { createHash } from 'node:crypto'
import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  unlink,
  writeFile,
} from 'node:fs/promises'
import { join } from 'node:path'
import {
  skillCreateOutputSchema,
  skillGetOutputSchema,
  skillListOutputSchema,
} from '@patchbay/contracts'
import { expect } from './installation.js'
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
  discoverSkillTools,
  openSkillsAccess,
  skillFiles,
} from './skills-fixture.js'

const utilityRoot =
  '\uFEFF---\r\nname: >- # loader label\r\n  utility-fixture\r\ndescription: A local fixture.\r\n---\r\nFixture instructions.\r\n'
const utilityBytes = Buffer.from([0x00, 0xff, 0x0d, 0x0a])
const utilityFiles = [
  { path: 'SKILL.md', encoding: 'utf-8', content: utilityRoot },
  { path: 'scripts/data.sh', encoding: 'base64', content: utilityBytes.toString('base64') },
]

function modifiedTimes(paths: string[]) {
  return Promise.all(
    paths.map(async (path) => {
      const info = await stat(path)
      return info.mtimeMs
    }),
  )
}

test('a Read Client installs a complete Skills catalog into its local directory', async ({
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
      await changeSkillsAccess(page, 'Write')
      const create = await describeSkillTool(mcp, 'skills.create')
      const created = await callSkillTool(mcp, create, { files: skillFiles })
      const skill = skillCreateOutputSchema.parse(created)
      const createdUtility = await callSkillTool(mcp, create, { files: utilityFiles })
      const utility = skillCreateOutputSchema.parse(createdUtility)
      await changeSkillsAccess(page, 'Read')
      const readTools = await discoverSkillTools(mcp)
      expect(readTools.map(({ toolName }) => toolName).sort()).toEqual([
        'skills.get',
        'skills.list',
      ])

      const list = await describeSkillTool(mcp, 'skills.list')
      const inFlight = await callSkillTool(mcp, list, { limit: 1 })
      const previous = skillListOutputSchema.parse(inFlight)
      expect(previous.localSyncPrefix).toBeNull()
      expect(previous.nextCursor).toEqual(expect.any(String))

      await page.goto(skill.dashboardUrl)
      const prefix = page.getByRole('textbox', { name: 'Local sync prefix' })
      await prefix.fill('PB')
      await expect(page.getByRole('button', { name: 'Save prefix' })).toBeDisabled()
      await prefix.fill('pb')
      await page.getByRole('button', { name: 'Save prefix' }).click()
      await expect(page.getByText('pb-memories-fixture', { exact: true })).toBeVisible()
      await expect(page.getByRole('link', { name: /memories-fixture/ })).toContainText('pb')
      await expect(page.getByRole('heading', { name: 'memories-fixture' })).toBeVisible()
      await expect(
        page.getByRole('region', { name: 'Read-only file viewer' }).locator('code'),
      ).toHaveText(skillFiles[0]?.content ?? '', { useInnerText: false })
      await expect(
        callSkillTool(mcp, list, { limit: 1, cursor: previous.nextCursor }),
      ).rejects.toMatchObject({
        code: -32602,
        data: { code: 'SKILL_CATALOG_CHANGED' },
      })

      const firstResult = await callSkillTool(mcp, list, { limit: 1 })
      const first = skillListOutputSchema.parse(firstResult)
      const finalResult = await callSkillTool(mcp, list, { limit: 1, cursor: first.nextCursor })
      const final = skillListOutputSchema.parse(finalResult)
      expect(first).toMatchObject({ complete: false, localSyncPrefix: 'pb' })
      expect(final).toMatchObject({ complete: true, localSyncPrefix: 'pb' })
      const entries = [...first.entries, ...final.entries]
      expect(entries).toEqual(expect.arrayContaining([skill, utility]))
      const get = await describeSkillTool(mcp, 'skills.get')
      const bundles = []
      for (const { skillId, revision } of entries) {
        const bundle = await callSkillTool(mcp, get, { skillId, revision })
        bundles.push(skillGetOutputSchema.parse(bundle))
      }
      expect(bundles.find(({ skillId }) => skillId === skill.skillId)?.files).toEqual(skillFiles)
      expect(bundles.find(({ skillId }) => skillId === utility.skillId)?.files).toEqual(
        utilityFiles,
      )

      const home = join(installation.directory, 'home')
      const directory = join(installation.directory, 'user-skills')
      await mkdir(home)
      await mkdir(directory)
      const privateDirectory = await mkdtemp(join(installation.directory, 'skills-input-'))
      const input = join(privateDirectory, 'catalog.json')
      const source = {
        sourceKey: 'codex:patchbay',
        pages: [
          { requestCursor: null, result: first },
          { requestCursor: first.nextCursor, result: final },
        ],
        bundles,
      }
      async function sync(sources: unknown[] = [source], override = true) {
        await writeFile(input, JSON.stringify({ version: 1, sources }), { mode: 0o600 })
        return installation
          .launch(
            ['skills', 'sync', '--from', input, ...(override ? ['--directory', directory] : [])],
            false,
            undefined,
            { HOME: home },
          )
          .result()
      }

      const memoriesPath = join(directory, 'pb-memories-fixture')
      const utilityPath = join(directory, 'pb-utility-fixture')
      const outside = join(installation.directory, 'outside-skills')
      await mkdir(memoriesPath)
      await mkdir(outside)
      const handwritten = join(memoriesPath, 'SKILL.md')
      await writeFile(handwritten, 'Handwritten local skill\n')
      await symlink(outside, utilityPath, 'dir')
      const unreachable = { sourceKey: 'codex:other-patchbay', unavailable: true }
      const occupied = await sync([source, unreachable])
      expect(occupied.code, occupied.stderr).toBe(1)
      expect(JSON.parse(occupied.stdout)).toMatchObject({
        installed: [],
        unavailable: [{ sourceKey: unreachable.sourceKey }],
        conflicts: expect.arrayContaining([
          {
            skillId: skill.skillId,
            path: 'pb-memories-fixture',
            reason: 'The local path is occupied.',
          },
          {
            skillId: utility.skillId,
            path: 'pb-utility-fixture',
            reason: 'The local path is occupied.',
          },
        ]),
      })
      const handwrittenContents = await readFile(handwritten, 'utf8')
      const outsideBefore = await readdir(outside)
      const occupiedUtility = await lstat(utilityPath)
      expect(handwrittenContents).toBe('Handwritten local skill\n')
      expect(occupiedUtility.isSymbolicLink()).toBe(true)
      expect(outsideBefore).toEqual([])
      await rm(memoriesPath, { recursive: true })
      await unlink(utilityPath)

      const applied = await sync()
      expect(applied.code, applied.stderr || applied.stdout).toBe(0)
      const expectedBundles = [
        {
          skill,
          path: 'pb-memories-fixture',
          files: [
            [
              'SKILL.md',
              Buffer.from(
                '---\nname: pb-memories-fixture\ndescription: Save a fixture note.\n---\nKeep this text.\n',
              ),
            ],
            ['agents/openai.yaml', Buffer.from(skillFiles[1]?.content ?? '')],
          ] as const,
        },
        {
          skill: utility,
          path: 'pb-utility-fixture',
          files: [
            [
              'SKILL.md',
              Buffer.from(
                '\uFEFF---\r\nname: >- # loader label\r\n  pb-utility-fixture\r\ndescription: A local fixture.\r\n---\r\nFixture instructions.\r\n',
              ),
            ],
            ['scripts/data.sh', utilityBytes],
          ] as const,
        },
      ]
      const manifestPath = join(directory, '.patchbay-skills.json')
      const settingsPath = join(home, '.config/patchbay/authored-skills.json')
      const installedFiles = [manifestPath, settingsPath]
      const expectedOwnership = []
      for (const { skill: entry, path, files } of expectedBundles) {
        const hashes = []
        for (const [file, bytes] of files) {
          const target = join(directory, path, file)
          const contents = await readFile(target)
          const info = await stat(target)
          expect(contents).toEqual(bytes)
          expect(info.mode & 0o111).toBe(0)
          installedFiles.push(target)
          hashes.push({ path: file, sha256: createHash('sha256').update(bytes).digest('hex') })
        }
        expectedOwnership.push({
          skillId: entry.skillId,
          installationId: first.installationId,
          revision: entry.revision,
          path,
          files: expect.arrayContaining(hashes),
        })
      }
      const manifest = await readFile(manifestPath, 'utf8')
      expect(JSON.parse(manifest)).toMatchObject({
        version: 1,
        directory,
        installed: expect.arrayContaining(expectedOwnership),
        sources: [
          {
            sourceKey: source.sourceKey,
            installationId: first.installationId,
            scopeId: first.scopeId,
            workspaceId: first.workspaceId,
            localSyncPrefix: 'pb',
          },
        ],
      })
      const settings = await readFile(settingsPath, 'utf8')
      expect(JSON.parse(settings)).toEqual({
        version: 1,
        directory,
        sources: [unreachable.sourceKey, source.sourceKey],
      })
      const installedNames = await readdir(directory)
      expect(installedNames.sort()).toEqual([
        '.patchbay-skills.json',
        'pb-memories-fixture',
        'pb-utility-fixture',
      ])

      const timestamps = await modifiedTimes(installedFiles)
      const repeated = await sync([source], false)
      expect(repeated.code, repeated.stderr || repeated.stdout).toBe(0)
      expect(JSON.parse(repeated.stdout)).toMatchObject({
        installed: [],
        unchanged: expect.arrayContaining(expectedOwnership),
      })

      const changed = bundles.map((bundle) => ({ ...bundle, revision: bundle.revision + 1 }))
      const crossedScope = bundles.map((bundle) => ({ ...bundle, scopeId: 'another-scope' }))
      const unsafe = bundles.map((bundle) => {
        return {
          ...bundle,
          files: [
            ...bundle.files,
            { path: '../outside-skills/injected.txt', content: 'unsafe path', encoding: 'utf-8' },
          ],
        }
      })
      for (const bad of [
        { ...source, pages: source.pages.slice(0, 1) },
        {
          ...source,
          pages: [
            source.pages[0],
            { requestCursor: first.nextCursor, result: { ...final, entries: first.entries } },
          ],
        },
        { ...source, bundles: changed },
        { ...source, bundles: crossedScope },
        { ...source, bundles: unsafe },
      ]) {
        const refused = await sync([bad], false)
        expect(refused.code, refused.stderr).toBe(1)
        expect(refused.stdout, refused.stderr).not.toBe('')
        expect(JSON.parse(refused.stdout)).toMatchObject({
          installed: [],
          unavailable: [{ sourceKey: source.sourceKey }],
        })
      }
      const finalManifest = await readFile(manifestPath, 'utf8')
      const finalTimestamps = await modifiedTimes(installedFiles)
      const outsideAfter = await readdir(outside)
      expect(finalManifest).toBe(manifest)
      expect(finalTimestamps).toEqual(timestamps)
      expect(outsideAfter).toEqual([])

      // Simulate a User writing a file just before the loader-facing file is published.
      const competingWrite = join(privateDirectory, 'competing-write.mjs')
      await writeFile(
        competingWrite,
        `
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { basename } from 'node:path'

const publish = fs.linkSync
fs.linkSync = (staged, path) => {
  if (path === 'SKILL.md' && basename(process.cwd()) === 'pb-memories-fixture') {
    fs.writeFileSync(path, 'Concurrent handwritten skill', { flag: 'wx' })
  }
  return publish(staged, path)
}
syncBuiltinESMExports()
`,
      )
      const contested = join(installation.directory, 'contested-skills')
      await writeFile(input, JSON.stringify({ version: 1, sources: [source] }), { mode: 0o600 })
      const interrupted = await installation
        .launch(['skills', 'sync', '--from', input, '--directory', contested], false, undefined, {
          HOME: home,
          NODE_OPTIONS: `--import ${competingWrite}`,
        })
        .result()
      expect(interrupted.code, interrupted.stderr).toBe(1)
      expect(interrupted.stderr).toContain('SKILL_SYNC_PATH_CHANGED')
      await expect(readFile(join(contested, '.patchbay-skills.json'))).rejects.toMatchObject({
        code: 'ENOENT',
      })
      const preserved = await readFile(join(contested, 'pb-memories-fixture', 'SKILL.md'), 'utf8')
      const pending = await readFile(join(contested, '.patchbay-skills-pending.json'), 'utf8')
      expect(preserved).toBe('Concurrent handwritten skill')
      expect(JSON.parse(pending)).toMatchObject({
        version: 1,
        before: null,
        after: { directory: contested, installed: expect.arrayContaining(expectedOwnership) },
        paths: expect.arrayContaining(
          expectedOwnership.map((evidence) => ({
            path: evidence.path,
            before: null,
            after: expect.objectContaining(evidence),
          })),
        ),
      })
    } finally {
      await mcp.close()
    }
  } finally {
    await client.close()
    await app.close()
  }
})
