import {
  type SkillFile,
  skillCreateOutputSchema,
  skillListOutputSchema,
  skillUpdateOutputSchema,
} from '@patchbay/contracts'
import { friend } from './github-fixture.js'
import { expect } from './installation.js'
import {
  assertToolDenied,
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
} from './skills-fixture.js'

const clientName = 'Skill Revision Client'
const supportingFiles = [
  {
    path: 'agents/openai.yaml',
    encoding: 'utf-8',
    content: 'interface:\r\n  display_name: Notes\r\n',
  },
  { path: 'references/fixture.bin', encoding: 'base64', content: 'AP+A' },
] satisfies SkillFile[]

function skillSource(
  name: string,
  instruction: string,
  description = 'Save a fixture note.',
): SkillFile {
  return {
    path: 'SKILL.md',
    encoding: 'utf-8',
    content: `---\nname: ${name}\ndescription: ${description}\n---\n${instruction}\n`,
  }
}

function mcpError(code: string) {
  return { code: -32602, data: { code } }
}

test('a Write Client renames and replaces a complete skill revision', async ({
  browser,
  page,
  installation,
}) => {
  test.setTimeout(60_000)
  const app = await personalInstallation(installation)
  try {
    const url = installation.url
    const resource = `${url}/mcp`
    const client = await personalClient(url, clientName)
    try {
      await app.claim(page)
      const tokens = await delegate(page, client, resource)
      const mcp = await connectMcp(resource, tokens.access_token)
      try {
        await openSkillsAccess(page, url, clientName)
        await changeSkillsAccess(page, 'Write')
        const create = await describeSkillTool(mcp, 'skills.create')
        const get = await describeSkillTool(mcp, 'skills.get')
        const list = await describeSkillTool(mcp, 'skills.list')
        const originalSource = skillSource('fixture-notes', 'Keep the original instructions.')
        const originalResult = await callSkillTool(mcp, create, {
          files: [
            originalSource,
            ...supportingFiles,
            {
              path: 'obsolete.txt',
              encoding: 'utf-8',
              content: 'Remove this file in the revision.',
            },
          ],
        })
        const original = skillCreateOutputSchema.parse(originalResult)

        const update = await describeSkillTool(mcp, 'skills.update', 'mutating')
        const description = 'Save and organize fixture notes.'
        const revisedSource = skillSource(
          'fixture-notes-guide',
          'Use the revised instructions.',
          description,
        )
        const revisedFiles = [revisedSource, ...supportingFiles]
        const updateResult = await callSkillTool(mcp, update, {
          skillId: original.skillId,
          revision: original.revision,
          files: revisedFiles,
        })
        const revised = { ...original, name: 'fixture-notes-guide', description, revision: 2 }
        expect(skillUpdateOutputSchema.parse(updateResult)).toEqual(revised)
        const revisedTarget = { skillId: revised.skillId, revision: revised.revision }
        const revisedBundle = await callSkillTool(mcp, get, revisedTarget)
        expect(revisedBundle).toMatchObject({
          ...revised,
          files: revisedFiles,
        })
        const catalogAfterRename = await callSkillTool(mcp, list)
        expect(catalogAfterRename).toMatchObject({ entries: [revised], complete: true })

        await page.goto(original.dashboardUrl)
        await expect(page.getByRole('heading', { name: 'fixture-notes-guide' })).toBeVisible()
        await expect(page.getByText(description, { exact: true })).toBeVisible()
        const tree = page.getByRole('navigation', { name: 'Skill library' })
        const renamed = tree.getByRole('link', { name: 'fixture-notes-guide', exact: true })
        await expect(renamed).toHaveAttribute('aria-current', 'page')
        await expect(tree.getByRole('link', { name: 'fixture-notes', exact: true })).toHaveCount(0)
        const viewer = page.getByRole('region', { name: 'Read-only file viewer' })
        await expect(viewer.getByRole('heading', { name: 'SKILL.md' })).toBeVisible()
        await viewer.getByRole('button', { name: 'View authored source' }).click()
        const viewedSource = await viewer.locator('code').textContent()
        expect(viewedSource).toBe(revisedSource.content)
        await tree.getByRole('button', { name: 'openai.yaml' }).click()
        await expect(viewer.getByRole('heading', { name: 'openai.yaml' })).toBeVisible()
        await expect(viewer.locator('code')).toContainText('display_name: Notes')

        await test.step('rejected updates preserve the current bundles', async () => {
          await expect(
            callSkillTool(mcp, update, {
              ...revisedTarget,
              files: [
                ...revisedFiles,
                { path: '../notes.txt', encoding: 'utf-8', content: 'Invalid' },
              ],
            }),
          ).rejects.toMatchObject(mcpError('INPUT_INVALID'))
          const bundleAfterInvalidUpdate = await callSkillTool(mcp, get, revisedTarget)
          expect(bundleAfterInvalidUpdate).toEqual(revisedBundle)

          await expect(
            callSkillTool(mcp, update, {
              skillId: original.skillId,
              revision: original.revision,
              files: [originalSource],
            }),
          ).rejects.toMatchObject(mcpError('SKILL_REVISION_CHANGED'))
          const bundleAfterStaleUpdate = await callSkillTool(mcp, get, revisedTarget)
          expect(bundleAfterStaleUpdate).toEqual(revisedBundle)

          const occupiedFiles = [skillSource('occupied-fixture', 'Keep the occupying skill.')]
          const occupiedResult = await callSkillTool(mcp, create, { files: occupiedFiles })
          const occupied = skillCreateOutputSchema.parse(occupiedResult)
          await expect(
            callSkillTool(mcp, update, {
              ...revisedTarget,
              files: [skillSource('occupied-fixture', 'Attempt to take the name.')],
            }),
          ).rejects.toMatchObject(mcpError('SKILL_NAME_CONFLICT'))
          const bundleAfterNameConflict = await callSkillTool(mcp, get, revisedTarget)
          expect(bundleAfterNameConflict).toEqual(revisedBundle)
          const occupiedBundle = await callSkillTool(mcp, get, {
            skillId: occupied.skillId,
            revision: occupied.revision,
          })
          expect(occupiedBundle).toMatchObject({ ...occupied, files: occupiedFiles })
        })

        await test.step('identical file bytes keep the current revision', async () => {
          const sameFiles = [
            ...supportingFiles,
            {
              ...revisedSource,
              encoding: 'base64',
              content: Buffer.from(revisedSource.content, 'utf8').toString('base64'),
            },
          ]
          const unchanged = await callSkillTool(mcp, update, { ...revisedTarget, files: sameFiles })
          expect(unchanged).toEqual(revised)
          const bundleAfterNoOp = await callSkillTool(mcp, get, revisedTarget)
          expect(bundleAfterNoOp).toEqual(revisedBundle)
        })

        await test.step('Write access is scoped to the current Personal Workspace', async () => {
          const otherClientName = 'Other Skill Revision Client'
          const otherPage = await browser.newPage()
          try {
            const otherClient = await personalClient(url, otherClientName)
            try {
              app.github.select(friend)
              await app.github.intercept(otherPage.context())
              const otherTokens = await delegate(otherPage, otherClient, resource, true)
              const otherMcp = await connectMcp(resource, otherTokens.access_token)
              try {
                await openSkillsAccess(otherPage, url, otherClientName)
                await changeSkillsAccess(otherPage, 'Write')
                const otherUpdate = await describeSkillTool(otherMcp, 'skills.update', 'mutating')
                await expect(
                  callSkillTool(otherMcp, otherUpdate, {
                    ...revisedTarget,
                    files: [originalSource],
                  }),
                ).rejects.toMatchObject(mcpError('TOOL_UNAVAILABLE'))
              } finally {
                await otherMcp.close()
              }
            } finally {
              await otherClient.close()
            }
          } finally {
            await otherPage.close()
          }
          const bundleAfterUnauthorizedUpdate = await callSkillTool(mcp, get, revisedTarget)
          expect(bundleAfterUnauthorizedUpdate).toEqual(revisedBundle)
        })

        await test.step('the former name is available to a new skill', async () => {
          const replacementFiles = [skillSource(original.name, 'Begin a new bundle.')]
          const replacementResult = await callSkillTool(mcp, create, { files: replacementFiles })
          const replacement = skillCreateOutputSchema.parse(replacementResult)
          expect(replacement).toMatchObject({ name: original.name, revision: 1, enabled: true })
          expect(replacement.skillId).not.toBe(revised.skillId)
          const bundleAfterCreate = await callSkillTool(mcp, get, revisedTarget)
          expect(bundleAfterCreate).toEqual(revisedBundle)
        })

        await test.step('a failed create leaves the preceding rename committed', async () => {
          const archiveFiles = [
            skillSource('fixture-notes-archive', 'Keep these instructions for reference.'),
            ...supportingFiles,
          ]
          const archiveResult = await callSkillTool(mcp, update, {
            ...revisedTarget,
            files: archiveFiles,
          })
          const archived = skillUpdateOutputSchema.parse(archiveResult)
          expect(archived).toMatchObject({
            skillId: revised.skillId,
            name: 'fixture-notes-archive',
            revision: 3,
          })
          await expect(
            callSkillTool(mcp, create, {
              files: [
                revisedSource,
                { path: '../notes.txt', encoding: 'utf-8', content: 'Invalid' },
              ],
            }),
          ).rejects.toMatchObject(mcpError('INPUT_INVALID'))
          const archivedBundle = await callSkillTool(mcp, get, {
            skillId: archived.skillId,
            revision: archived.revision,
          })
          expect(archivedBundle).toMatchObject({ ...archived, files: archiveFiles })
          const catalogResult = await callSkillTool(mcp, list)
          const { entries } = skillListOutputSchema.parse(catalogResult)
          expect(entries).toContainEqual({ ...archived, localSyncName: 'fixture-notes-archive' })
          expect(entries).not.toContainEqual(expect.objectContaining({ name: revised.name }))
        })

        await test.step('a live downgrade to Read withdraws update access', async () => {
          await openSkillsAccess(page, url, clientName)
          await changeSkillsAccess(page, 'Read')
          const availableTools = await discoverSkillTools(mcp)
          expect(availableTools).not.toContainEqual(
            expect.objectContaining({ toolName: 'skills.update' }),
          )
          await assertToolDenied(mcp, update)
        })
      } finally {
        await mcp.close()
      }
    } finally {
      await client.close()
    }
  } finally {
    await app.close()
  }
})
