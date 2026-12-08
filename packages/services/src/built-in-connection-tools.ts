import type { toolSearchSchema } from '@patchbay/contracts'
import { connectionInventoryTool } from './connection-inventory.js'
import { toolSearchPage } from './tool-search-page.js'

const builtInDefinitions = [
  {
    ...connectionInventoryTool,
    summary: connectionInventoryTool.description,
  },
]

export function builtInConnectionTools() {
  return builtInDefinitions.map(({ toolName, summary, inputSchema }) => ({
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
  args: typeof toolSearchSchema._output,
  context: { authorizationId: string; resource: string },
  key: Buffer,
  installationId: string,
) {
  const query = args.query?.toLowerCase() ?? ''
  const items = builtInDefinitions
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
