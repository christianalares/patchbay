import type { toolSearchSchema } from '@patchbay/contracts'
import { connectionInventoryTool } from './connection-inventory.js'
import { skillTools } from './skill-tools.js'
import { toolSearchPage } from './tool-search-page.js'

const builtInDefinitions = [connectionInventoryTool, ...skillTools]

export function builtInConnectionTools() {
  return builtInDefinitions.map(({ toolName, description, inputSchema }) => {
    return {
      name: toolName,
      summary: description,
      inputs: Object.entries(inputSchema.properties ?? {}).map(([name, schema]) => {
        return {
          name,
          type:
            typeof schema === 'object' && typeof schema.type === 'string' ? schema.type : 'JSON',
          required: inputSchema.required?.includes(name) ?? false,
        }
      }),
    }
  })
}

export function searchBuiltInConnectionTools(
  args: typeof toolSearchSchema._output,
  context: { authorizationId: string; resource: string },
  key: Buffer,
  installationId: string,
  permittedSkills: typeof skillTools,
) {
  const query = args.query?.toLowerCase() ?? ''
  const items = [connectionInventoryTool, ...permittedSkills]
    .filter(({ connectionName, providerName, toolName, description }) => {
      return [connectionName, providerName, toolName, description].some((text) => {
        return text.toLowerCase().includes(query)
      })
    })
    .map(
      ({
        connectionId,
        connectionName,
        providerName,
        toolId,
        toolName,
        description,
        definitionFingerprint,
      }) => {
        return {
          connectionId,
          connectionName,
          providerName,
          toolId,
          toolName,
          description: description.slice(0, 300),
          definitionFingerprint,
        }
      },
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
