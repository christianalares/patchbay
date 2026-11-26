import {
  catalogDigestSchema,
  catalogSelectionSchema,
  catalogSetupSchema,
  connectionAdapterSchema,
  connectionCredentialTypeSchema,
  connectionProtocolVersionSchema,
  connectionSettingsSchema,
  providerDefinitionSchema,
} from "@patchbay/contracts";
import { z } from "zod";
import { canonical, capabilities, digest } from "./catalog-validation.js";
import {
  assertRestoreVersion,
  restoreFailure,
  restoreJson,
} from "./restore-format.js";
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
const requiredDefinitionSchema = z.preprocess((input) => {
  assertRestoreVersion(input, "schemaVersion");
  const value = z.record(z.string(), z.unknown()).safeParse(input);
  const setups = value.success
    ? z
        .array(z.record(z.string(), z.unknown()))
        .max(8)
        .safeParse(value.data.setups)
    : null;
  if (setups?.success) {
    for (const setup of setups.data) {
      if (
        typeof setup.profile === "string" &&
        !catalogSetupSchema.shape.profile.safeParse(setup.profile).success
      ) {
        throw restoreFailure("BACKUP_INCOMPATIBLE");
      }
      if (
        Array.isArray(setup.requires) &&
        setup.requires.some((required) => {
          return (
            typeof required === "string" && !capabilities.includes(required)
          );
        })
      ) {
        throw restoreFailure("BACKUP_INCOMPATIBLE");
      }
      const target = z.record(z.string(), z.unknown()).safeParse(setup.target);
      if (
        target.success &&
        typeof target.data.protocolVersion === "string" &&
        !connectionProtocolVersionSchema.safeParse(target.data.protocolVersion)
          .success
      ) {
        throw restoreFailure("BACKUP_INCOMPATIBLE");
      }
    }
  }
  return input;
}, providerDefinitionSchema);
export const restorePinSchema = catalogSelectionSchema.extend({
  setupId: z.string().max(80),
  definition: requiredDefinitionSchema,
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
      canonical(requiredDefinitionSchema.parse(raw)) ||
    digest(canonical(["patchbay.provider-definition.v1", raw])) !== pin.digest
  ) {
    throw restoreFailure();
  }
  return pin;
}

export function validateRestoreConnectionSettings(
  saved: Pick<
    typeof connection.$inferSelect,
    | "adapter"
    | "securityScheme"
    | "securitySelections"
    | "name"
    | "providerName"
    | "endpoint"
    | "network"
    | "allowPlaintextCredentials"
    | "protocolVersion"
    | "credentialType"
    | "headerName"
  >,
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
  if (
    (settings.adapter === "slack-browser") !==
    (settings.credential.type === "slack-session")
  ) {
    throw restoreFailure();
  }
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
