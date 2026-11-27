import {
  builtInPatchbayConnection,
  shortcutBootstrapQuery,
} from "@patchbay/contracts";
import { z } from "zod";
import { shortcutSyncInstructions } from "./connection-shortcut-sync-instructions.js";
import { toolDefinitionFingerprint } from "./tool-fingerprint.js";

const {
  id: connectionId,
  name: connectionName,
  shortcutList,
  shortcutGet,
} = builtInPatchbayConnection;

const canonicalUuid = z
  .uuid()
  .length(36)
  .regex(/^[a-f0-9-]+$/);
const revision = z
  .string()
  .length(71)
  .regex(/^sha256:[a-f0-9]{64}$/);
const cursor = z.string().max(4096);
export const shortcutListInput = z.strictObject({
  cursor: cursor.optional(),
  limit: z.number().int().min(1).max(50).default(20),
});
export const shortcutGetInput = z.strictObject({
  connectionId: canonicalUuid,
  revision,
});

const entryFields = {
  kind: z.literal("connection-shortcut"),
  connectionId: canonicalUuid,
  connectionName: z.string(),
  name: z.string(),
  revision,
};
const catalogFields = {
  version: z.literal(1),
  installationId: canonicalUuid,
  entries: z.array(z.strictObject(entryFields)),
};
const groupCatalogFields = {
  ...catalogFields,
  groupId: canonicalUuid,
  groupName: z.string(),
};
const listOutput = z.discriminatedUnion("complete", [
  z.strictObject({ ...groupCatalogFields, complete: z.literal(true) }),
  z.strictObject({
    ...groupCatalogFields,
    complete: z.literal(false),
    nextCursor: cursor,
  }),
]);
const humanCatalogFields = {
  ...catalogFields,
  scope: z.literal("human-client"),
  scopeId: z
    .string()
    .length(43)
    .regex(/^[A-Za-z0-9_-]+$/),
};
const humanListOutput = z.discriminatedUnion("complete", [
  z.strictObject({ ...humanCatalogFields, complete: z.literal(true) }),
  z.strictObject({
    ...humanCatalogFields,
    complete: z.literal(false),
    nextCursor: cursor,
  }),
]);
const getOutput = z.strictObject({
  ...entryFields,
  version: z.literal(1),
  installationId: canonicalUuid,
  files: z.tuple([
    z.strictObject({
      path: z.literal("SKILL.md"),
      encoding: z.literal("utf-8"),
      content: z.string(),
    }),
  ]),
});

function defineShortcutTool(
  operation: typeof shortcutList | typeof shortcutGet,
  summary: string,
  input: typeof shortcutListInput | typeof shortcutGetInput,
  output: typeof listOutput | typeof humanListOutput | typeof getOutput,
  description = summary,
) {
  const definition = {
    name: operation.name,
    description,
    inputSchema: z.toJSONSchema(input, { io: "input" }),
    outputSchema: z.toJSONSchema(output),
  };
  return {
    connectionId,
    connectionName,
    providerName: connectionName,
    toolId: operation.id,
    toolName: definition.name,
    definitionFingerprint: toolDefinitionFingerprint(
      "first-party",
      definition,
      1,
    ),
    summary,
    description: definition.description,
    inputSchema: definition.inputSchema,
    outputSchema: definition.outputSchema,
  };
}

export const shortcutTools = [
  defineShortcutTool(
    shortcutList,
    `List Connection Shortcuts for the current Access Group. To sync Patchbay skills, use the exact query "${shortcutBootstrapQuery}" and describe skills.list for the workflow.`,
    shortcutListInput,
    listOutput,
    shortcutSyncInstructions,
  ),
  defineShortcutTool(
    shortcutGet,
    "Get the UTF-8 SKILL.md for a granted Connection using its ID and the revision from skills.list. Relist if the revision changed.",
    shortcutGetInput,
    getOutput,
  ),
] as const;

export const humanShortcutTools = [
  defineShortcutTool(
    shortcutList,
    `List Connection Shortcuts accessible to the current Client Authorization. To sync Patchbay skills, use the exact query "${shortcutBootstrapQuery}" and describe skills.list for the workflow.`,
    shortcutListInput,
    humanListOutput,
    shortcutSyncInstructions,
  ),
  shortcutTools[1],
];
