import { OperationError } from '@patchbay/utils'
import { z } from 'zod'

export type ConsumerToolAuthority = {
  dashboardOrigin: string
  authorizationId: string
  clientId: string
  resource: string
  expiresAt: number
}
export const openapiResponsesSchema = z.object({
  responses: z.array(z.object({ status: z.string(), media: z.string(), schema: z.json() })),
})
export const definitionSchema = z.looseObject({
  name: z.string(),
  title: z.string().optional(),
  description: z.string().optional(),
  inputSchema: z.object({ type: z.literal('object') }).catchall(z.json()),
  outputSchema: z.record(z.string(), z.json()).optional(),
})
export function toolUnavailable() {
  return new OperationError(
    'TOOL_UNAVAILABLE',
    'This tool is unavailable under current access. Search the permitted tools again.',
  )
}
export function invalidToolInput() {
  return new OperationError(
    'INPUT_INVALID',
    'Supply only the documented tool arguments with valid identifiers and JSON values.',
  )
}

export function toolDefinitionChanged() {
  return new OperationError(
    'TOOL_DEFINITION_CHANGED',
    "This tool's definition changed. Describe it again before making a new call.",
  )
}
