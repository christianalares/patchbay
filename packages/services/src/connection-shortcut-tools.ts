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
  groupId: canonicalUuid,
  groupName: z.string(),
  entries: z.array(z.strictObject(entryFields)),
};
const listOutput = z.discriminatedUnion("complete", [
  z.strictObject({ ...catalogFields, complete: z.literal(true) }),
  z.strictObject({
    ...catalogFields,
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
  output: typeof listOutput | typeof getOutput,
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
    `To sync Patchbay skills, use the exact unscoped query "${shortcutBootstrapQuery}" to find skills.list and skills.get. Describe each operation before calling it with its current fingerprint. Read the catalog on your configured Patchbay endpoint through the final complete page before using it. Follow nextCursor with the same limit and restart from the first page if the catalog changes. Fetch each bundle with skills.get using the advertised Connection ID and revision.`,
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
];
