import { builtInPatchbayConnection } from "@patchbay/contracts";
import { expect } from "./installation.js";

export function externalSearchItems<
  T extends {
    connectionId: string;
    toolId: string;
    toolName: string;
    definitionFingerprint: string;
  },
>(items: T[]) {
  const { id, shortcutGet, shortcutList } = builtInPatchbayConnection;
  expect(items.filter((item) => item.connectionId === id)).toMatchObject([
    { toolId: shortcutGet.id, toolName: shortcutGet.name },
    { toolId: shortcutList.id, toolName: shortcutList.name },
  ]);
  return items.filter((item) => item.connectionId !== id);
}
