import type { toolSearchSchema } from '@patchbay/contracts'
import { connectionInventoryTool } from './connection-inventory.js'
import { humanShortcutTools, shortcutTools } from './connection-shortcut-tools.js'
import { toolSearchPage } from './tool-search-page.js'

type BuiltInToolProfile = 'owner' | 'workspace' | 'hosted' | 'bot'

function builtInDefinitions(profile: BuiltInToolProfile) {
  const shortcuts = profile === 'owner' ? shortcutTools : humanShortcutTools
  return [
    {
      ...connectionInventoryTool,
      summary: connectionInventoryTool.description,
    },
    ...(profile === 'hosted' || profile === 'bot' ? [] : shortcuts),
  ]
}

export function builtInConnectionTools(profile: BuiltInToolProfile) {
  return builtInDefinitions(profile).map(({ toolName, summary, inputSchema }) => ({
    name: toolName,
    summary,
    inputs: Object.entries(inputSchema.properties ?? {}).map(([name, schema]) => ({
      name,
      type: typeof schema === 'object' && typeof schema.type === 'string' ? schema.type : 'JSON',
      required: inputSchema.required?.includes(name) ?? false,
    })),
  }))
}

export function searchBuiltInConnectionTools(
  profile: BuiltInToolProfile,
  args: typeof toolSearchSchema._output,
  context: { authorizationId: string; resource: string },
  key: Buffer,
  installationId: string,
) {
  const query = args.query?.toLowerCase() ?? ''
  const items = builtInDefinitions(profile)
    .filter(({ connectionName, providerName, toolName, summary }) =>
      [connectionName, providerName, toolName, summary].some((text) =>
        text.toLowerCase().includes(query),
      ),
    )
    .map(
      ({
        connectionId,
        connectionName,
        providerName,
        toolId,
        toolName,
        summary,
        definitionFingerprint,
      }) => ({
        connectionId,
        connectionName,
        providerName,
        toolId,
        toolName,
        description: summary.slice(0, 300),
        definitionFingerprint,
      }),
    )
    .sort((a, b) => a.toolId.localeCompare(b.toolId))
  const binding = JSON.stringify([
    'built-in-tools',
    context.authorizationId,
    context.resource,
    query,
    args.limit,
    items,
  ])
  return toolSearchPage(items, args, binding, key, installationId)
}
