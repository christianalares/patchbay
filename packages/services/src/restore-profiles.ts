import {
  catalogDigestSchema,
  catalogSelectionSchema,
  connectionAdapterSchema,
  connectionCredentialTypeSchema,
  connectionProtocolVersionSchema,
  connectionSettingsSchema,
  providerDefinitionSchema,
} from "@patchbay/contracts";
import { z } from "zod";
import { canonical, digest } from "./catalog-validation.js";
import { restoreFailure, restoreJson } from "./restore-format.js";
import type { connection } from "./schema.js";
import { validateTarget } from "./upstream-target.js";

const integer = z.int().nonnegative();
export const restoreProvenanceSchema = z.strictObject({
  kind: z.enum(["signed", "owner-local", "bundled"]),
  keyIds: z.array(catalogDigestSchema).max(2),
  payloadDigest: catalogDigestSchema.nullable(),
  sourceGeneration: integer,
  release: z.string().max(64).optional(),
  seedDigest: catalogDigestSchema.optional(),
  parent: catalogSelectionSchema.optional(),
});
export const restorePinSchema = catalogSelectionSchema.extend({
  setupId: z.string().max(80),
  definition: providerDefinitionSchema,
  definitionJson: z.string().max(8 * 1024 * 1024),
  account: z.string().max(2000),
  resource: z.string().max(2048),
  sourceGeneration: integer,
  provenance: restoreProvenanceSchema,
});

export function validateRestorePin(input: unknown) {
  const pin = restorePinSchema.parse(input);
  const raw = restoreJson(Buffer.from(pin.definitionJson));
  if (
    pin.definition.providerId !== pin.providerId ||
    pin.definition.revision !== pin.revision ||
    !pin.definition.setups.some((setup) => setup.id === pin.setupId) ||
    canonical(pin.definition) !==
      canonical(providerDefinitionSchema.parse(raw)) ||
    digest(canonical(["patchbay.provider-definition.v1", raw])) !== pin.digest
  ) {
    throw restoreFailure();
  }
  return pin;
}

export function validateRestoreConnectionSettings(
  saved: typeof connection.$inferSelect,
) {
  assertRestoreConnectionProfile(saved);
  const settings = connectionSettingsSchema.parse({
    adapter: saved.adapter,
    securityScheme: saved.securityScheme,
    securitySelections: saved.securitySelections,
    name: saved.name,
    providerName: saved.providerName,
    endpoint: saved.endpoint,
    network: saved.network,
    allowPlaintextCredentials: saved.allowPlaintextCredentials,
    protocolVersion: saved.protocolVersion,
    credential: {
      type: saved.credentialType,
      ...(saved.headerName ? { headerName: saved.headerName } : {}),
    },
  });
  validateTarget(settings, settings.credential.type !== "none");
  return settings;
}

export function assertRestoreConnectionProfile(input: unknown) {
  const parsed = z.record(z.string(), z.unknown()).safeParse(input);
  if (!parsed.success) {
    return;
  }
  for (const [field, schema] of [
    ["adapter", connectionAdapterSchema],
    ["credentialType", connectionCredentialTypeSchema],
    ["protocolVersion", connectionProtocolVersionSchema],
  ] as const) {
    const value = parsed.data[field];
    if (typeof value === "string" && !schema.safeParse(value).success) {
      throw restoreFailure("BACKUP_INCOMPATIBLE");
    }
  }
}
