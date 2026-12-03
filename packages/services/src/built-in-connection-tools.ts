import { connectionInventoryTool } from './connection-inventory.js'
import { humanShortcutTools, shortcutTools } from './connection-shortcut-tools.js'

export function builtInConnectionTools(profile: 'owner' | 'workspace' | 'hosted') {
  const shortcuts = profile === 'owner' ? shortcutTools : humanShortcutTools
  const tools = [
    {
      toolName: connectionInventoryTool.toolName,
      summary: connectionInventoryTool.description,
      inputSchema: connectionInventoryTool.inputSchema,
    },
    ...(profile === 'hosted' ? [] : shortcuts),
  ]

  return tools.map(({ toolName, summary, inputSchema }) => ({
    name: toolName,
    summary,
    inputs: Object.entries(inputSchema.properties ?? {}).map(([name, schema]) => ({
      name,
      type: typeof schema === 'object' && typeof schema.type === 'string' ? schema.type : 'JSON',
      required: inputSchema.required?.includes(name) ?? false,
    })),
  }))
}
