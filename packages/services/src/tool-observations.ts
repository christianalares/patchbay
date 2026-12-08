import { randomUUID } from 'node:crypto'
import type { connectionTool } from './postgres-schema.js'
import type { prepareTools } from './tool-preparation.js'

export function toolObservationChanges(
  connectionId: string,
  tools: (Awaited<ReturnType<typeof prepareTools>>[number] & {
    credentialId?: string | null
  })[],
  previous: (typeof connectionTool.$inferSelect)[],
) {
  const names = new Set(tools.map((tool) => tool.name))
  const missing = previous.filter((old) => old.available && !names.has(old.name))
  const records = tools.map((tool) => {
    const old = previous.find((saved) => saved.name === tool.name)
    const changed = old?.fingerprint !== tool.fingerprint || old?.available !== tool.available

    return {
      ...tool,
      credentialId: tool.credentialId ?? null,
      definition: tool.definition ? JSON.stringify(tool.definition) : null,
      id: old?.id ?? randomUUID(),
      connectionId,
      observationRevision: (old?.observationRevision ?? 0) + (changed ? 1 : 0),
    }
  })

  return { missing, records }
}
