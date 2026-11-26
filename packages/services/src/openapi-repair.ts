import type { ConnectionSettings } from "@patchbay/contracts";
import { OperationError, tryCatch } from "@patchbay/utils";
import { z } from "zod";
import type { CatalogPin } from "./catalog-state.js";
import { notionApiVersion } from "./provider-definitions/notion.js";
import { createTargetFetch } from "./upstream-target.js";

const notionBase = "https://api.notion.com/v1";
const notionBotIdentity = z.object({
  object: z.literal("user"),
  type: z.literal("bot"),
  id: z.uuid(),
});

export function openapiRepairVerifier(
  pin: CatalogPin | undefined,
  settings: ConnectionSettings,
) {
  if (
    pin?.origin !== "bundled" ||
    pin.provenance.kind !== "bundled" ||
    pin.providerId !== "notion" ||
    pin.setupId !== "internal-rest" ||
    settings.endpoint !== notionBase ||
    settings.securityScheme !== "NotionInternalToken" ||
    settings.credential.type !== "bearer"
  ) {
    throw new OperationError(
      "WORKSPACE_REPAIR_UNVERIFIABLE",
      "This OpenAPI setup has no supported credential check. The Shared Connection remains paused.",
    );
  }

  return async (
    secret: string,
    signal: AbortSignal,
    assertCurrent: () => void,
  ) => {
    const url = new URL(`${notionBase}/users/me`);
    const fetch = createTargetFetch(
      settings,
      signal,
      assertCurrent,
      undefined,
      {
        url,
        responseProfile: "openapi",
      },
    );
    const response = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Notion-Version": notionApiVersion,
        Accept: "application/json",
      },
    });
    const [error, value] = await tryCatch(
      (): Promise<unknown> => response.json(),
    );
    const identity = notionBotIdentity.safeParse(value);
    if (error || !identity.success) {
      throw new OperationError(
        "WORKSPACE_REPAIR_UNVERIFIABLE",
        "Notion did not confirm the replacement integration. The Shared Connection remains paused.",
      );
    }
    return { issuer: notionBase, subject: identity.data.id };
  };
}
