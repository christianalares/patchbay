import {
  builtInPatchbayConnection,
  connectionInventoryBootstrapQuery,
  connectionInventoryInputSchema,
  connectionInventoryOutputSchema,
  type toolSearchSchema,
} from '@patchbay/contracts'
import { z } from 'zod'
import { toolDefinitionFingerprint } from './tool-fingerprint.js'
import { toolSearchPage } from './tool-search-page.js'

const { id, name, connectionList } = builtInPatchbayConnection
const definition = {
  name: connectionList.name,
  description:
    'List external Connections accessible to the current Client Authorization. Returns exact Connection and Workspace names from Patchbay.',
  inputSchema: z.toJSONSchema(connectionInventoryInputSchema, { io: 'input' }),
  outputSchema: z.toJSONSchema(connectionInventoryOutputSchema),
}

export const connectionInventorySearchItem = {
  connectionId: id,
  connectionName: name,
  providerName: name,
  toolId: connectionList.id,
  toolName: definition.name,
  description: definition.description,
  definitionFingerprint: toolDefinitionFingerprint('first-party', definition, 1),
}

export const connectionInventoryTool = {
  ...connectionInventorySearchItem,
  inputSchema: definition.inputSchema,
  outputSchema: definition.outputSchema,
  classification: { value: 'read-only', provenance: 'release' },
  untrusted: false,
}

export type ConnectionInventoryInput = typeof connectionInventoryInputSchema._output
export type InventoryConnection =
  (typeof connectionInventoryOutputSchema._output)['connections'][number]

export function isConnectionInventoryBootstrap(args: typeof toolSearchSchema._output) {
  return (
    !args.connectionId &&
    args.query?.trim().toLowerCase() === connectionInventoryBootstrapQuery.toLowerCase()
  )
}

export async function connectionInventoryPage(
  connections: InventoryConnection[],
  args: ConnectionInventoryInput,
  context: { authorizationId: string; resource: string },
  key: Buffer,
  installationId: string,
): Promise<typeof connectionInventoryOutputSchema._output> {
  const query = args.query?.toLowerCase() ?? ''
  const matches = connections.filter(({ connectionName, providerName, workspaceName }) => {
    return [connectionName, providerName, workspaceName ?? ''].some((value) => {
      return value.toLowerCase().includes(query)
    })
  })
  matches.sort((a, b) => {
    return (
      (a.workspaceName ?? '').localeCompare(b.workspaceName ?? '') ||
      a.connectionName.localeCompare(b.connectionName) ||
      a.connectionId.localeCompare(b.connectionId)
    )
  })
  const binding = JSON.stringify([
    connectionList.name,
    context.authorizationId,
    context.resource,
    query,
    args.limit,
    matches,
  ])
  const { items, ...page } = await toolSearchPage(matches, args, binding, key, installationId)

  return { connections: items, ...page }
}
