import { createHmac } from 'node:crypto'
import type { Client } from '@modelcontextprotocol/client'
import { toolTargetSchema } from '@patchbay/contracts'
import type { Page } from '@playwright/test'
import { z } from 'zod'
import { openClientAction } from './client-controls.js'
import { expect, postgresTestSecret } from './installation.js'

export const skillFiles = [
  {
    path: 'SKILL.md',
    encoding: 'utf-8',
    content:
      '---\nname: memories-fixture\ndescription: Save a fixture note.\n---\nKeep this text.\n',
  },
  {
    path: 'agents/openai.yaml',
    encoding: 'utf-8',
    content: 'interface:\n  display_name: Fixture memories\n',
  },
]

// Recreate the released ownership marker using the isolated installation's fixture key.
export function legacySkillScopeId(
  installationId: string,
  authorizationId: string,
  resource: string,
) {
  return createHmac('sha256', Buffer.from(postgresTestSecret, 'hex'))
    .update(JSON.stringify(['skills-scope-v1', installationId, authorizationId, resource]))
    .digest('base64url')
}

export async function openSkillsAccess(page: Page, dashboardOrigin: string, clientName: string) {
  await page.goto(`${dashboardOrigin}/clients`)
  await openClientAction(page, clientName, 'Edit')
  const access = page.getByRole('combobox', { name: 'Skills access' })
  await expect(access).toBeVisible()
  return access
}

export async function changeSkillsAccess(page: Page, value: 'Read' | 'Write' | 'No access') {
  const access = page.getByRole('combobox', { name: 'Skills access' })
  await access.click()
  await page.getByRole('option', { name: value, exact: true }).click()
  await page.getByRole('button', { name: 'Save access' }).click()
  await expect(access).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Save access' })).toBeDisabled()
  await expect(access).toContainText(value)
}

const skillDiscoverySchema = z.object({
  items: z.array(toolTargetSchema.extend({ toolName: z.string() }).strip()),
})

export async function discoverSkillTools(mcp: Client) {
  const result = await mcp.callTool({
    name: 'patchbay.search',
    arguments: { kind: 'built-in-tools', query: 'skills' },
  })
  return skillDiscoverySchema.parse(result.structuredContent).items
}

export async function describeSkillTool(
  mcp: Client,
  toolName: string,
  expectedClassification: 'mutating' | 'read-only' = toolName === 'skills.create'
    ? 'mutating'
    : 'read-only',
) {
  const items = await discoverSkillTools(mcp)
  const item = items.find((item) => item.toolName === toolName)
  if (!item) {
    throw new Error(`Expected to discover ${toolName}.`)
  }
  const { connectionId, toolId } = item
  const result = await mcp.callTool({
    name: 'patchbay.describe',
    arguments: { connectionId, toolId },
  })
  expect(result.structuredContent).toMatchObject({
    toolName,
    untrusted: false,
    classification: {
      provenance: 'release',
      value: expectedClassification,
    },
  })
  const { definitionFingerprint, description } = z
    .object({ definitionFingerprint: z.string(), description: z.string() })
    .parse(result.structuredContent)

  return { connectionId, toolId, definitionFingerprint, description }
}

export async function callSkillTool(
  mcp: Client,
  target: Awaited<ReturnType<typeof describeSkillTool>>,
  args: Record<string, unknown> = {},
) {
  const { connectionId, toolId, definitionFingerprint } = target
  const result = await mcp.callTool({
    name: 'patchbay.call',
    arguments: { connectionId, toolId, definitionFingerprint, arguments: args },
  })
  return result.structuredContent
}
