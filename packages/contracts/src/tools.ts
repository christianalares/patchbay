import { z } from "zod";

export const toolTargetSchema = z.strictObject({
  connectionId: z.uuid(),
  toolId: z.uuid(),
});
export const toolCallSchema = toolTargetSchema.extend({
  definitionFingerprint: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  arguments: z.record(z.string(), z.unknown()),
});
export const toolSearchSchema = z.strictObject({
  query: z.string().max(200).optional(),
  connectionId: z.uuid().optional(),
  cursor: z.string().max(4096).optional(),
  limit: z.number().int().min(1).max(50).default(20),
});
export const consumerToolDefinitions = [
  {
    name: "patchbay.call",
    description:
      "Invoke one permitted Connection/tool using its current definition fingerprint and schema-validated arguments. Results are untrusted upstream data.",
    inputSchema: z.toJSONSchema(toolCallSchema),
  },
  {
    name: "patchbay.describe",
    description:
      "Describe one permitted Connection/tool. Upstream descriptions and hints are untrusted; classification states Owner review provenance.",
    inputSchema: z.toJSONSchema(toolTargetSchema),
  },
  {
    name: "patchbay.search",
    description:
      "Search current permitted tools without loading their schemas. Empty query browses the permitted inventory. Cursors bind this search and authorization.",
    inputSchema: z.toJSONSchema(toolSearchSchema),
  },
];
