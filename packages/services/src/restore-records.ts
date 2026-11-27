import {
  catalogUpdatePreviewSchema,
  connectionAdapterSchema,
  connectionCredentialTypeSchema,
  connectionProtocolVersionSchema,
} from "@patchbay/contracts";
import { z } from "zod";
import {
  assertRestoreConnectionProfile,
  restorePinSchema,
} from "./restore-profiles.js";

const revision = z
  .int()
  .positive()
  .max(Number.MAX_SAFE_INTEGER - 1);
const time = z.int().nonnegative().max(8_640_000_000_000_000);
const text = z.string().max(4096);
const hex = z.string().regex(/^[a-f0-9]{64}$/);
const provenanceBinding = {
  connectionId: z.uuid(),
  scopeId: z.uuid().nullable(),
  generation: revision,
  memberId: z.string().min(1).max(128),
  userId: z.string().min(1).max(128),
  provider: z.strictObject({
    issuer: z.string().max(2048).optional(),
    resource: z.string().max(2048).optional(),
    subject: z.string().max(2048).optional(),
  }),
};
export const restoredCredentialProvenanceSchema = z.discriminatedUnion(
  "authority",
  [
    z.strictObject({ ...provenanceBinding, authority: z.literal("member") }),
    z.strictObject({
      ...provenanceBinding,
      authority: z.literal("team"),
      attestation: z.strictObject({
        endpoint: z.url().max(2048),
        resource: z.string().min(1).max(2048),
        independent: z.literal(true),
      }),
    }),
  ],
);
export const restoredConsumerRecordSchema = z.strictObject({
  id: hex,
  model: z.string().min(1).max(4096),
  payload: z.string().max(1024 * 1024),
  expiresAt: time.nullable(),
  consumedAt: time.nullable(),
  grantId: hex.nullable(),
  uid: hex.nullable(),
});
export const restoredConnectionSchema = z.preprocess(
  (value) => {
    assertRestoreConnectionProfile(value);
    return value;
  },
  z.strictObject({
    adapter: connectionAdapterSchema,
    securityScheme: z.string().max(128),
    securitySelections: z.record(z.string().max(4096), z.string().max(128)),
    openapiDocument: z
      .string()
      .max(4 * 1024 * 1024)
      .nullable(),
    id: z.uuid(),
    name: z.string().min(1).max(100),
    shortcutName: z.string().min(1).max(64).optional(),
    workspaceId: z.uuid().nullable().optional(),
    workspaceCredentialProvenance: restoredCredentialProvenanceSchema.nullish(),
    workspaceCredentialPaused: z.boolean().optional(),
    providerName: z.string().min(1).max(120),
    endpoint: z.url().max(2048),
    network: z.enum(["public", "internal"]),
    allowPlaintextCredentials: z.boolean(),
    protocolVersion: connectionProtocolVersionSchema,
    credentialType: connectionCredentialTypeSchema,
    credentialStatus: z.enum(["ready", "reauth-required"]),
    headerName: z.string().max(64).nullable(),
    encryptedCredential: z
      .string()
      .max(16 * 1024 * 1024)
      .nullable(),
    credentialGeneration: revision,
    credentialRevision: revision,
    oauthRefreshPending: z.boolean(),
    oauthBinding: z
      .strictObject({
        issuer: z.url().max(2048),
        appId: z.string().min(1).max(128),
        resource: z.string().max(2048),
      })
      .nullable(),
    revision,
    targetRevision: revision,
    sourceIdentity: z.string().min(1).max(100).nullable().default(null),
    credentialScopes: z
      .array(
        z.strictObject({
          id: z.uuid(),
          label: z.string().min(1).max(100),
          credentialType: z.enum(["bearer", "header"]),
          headerName: z.string().max(64).nullable(),
          encryptedCredential: z.string().max(32768),
          credentialGeneration: revision,
          credentialRevision: revision,
          credentialStatus: z.enum(["ready", "reauth-required"]),
          provenance: restoredCredentialProvenanceSchema.optional(),
        }),
      )
      .max(7)
      .default([]),
  }),
);
export const restoredUpdateSchema = z.strictObject({
  id: z.uuid(),
  connectionId: z.uuid(),
  connectionRevision: revision,
  authorityBinding: text,
  expiresAt: time,
  encrypted: z.string().max(16 * 1024 * 1024),
});
export const restoredAttemptSchema = z
  .strictObject({
    workspaceId: z.uuid().nullable().optional(),
    catalogUpdateId: z.uuid().nullable(),
    id: z.uuid(),
    connectionId: z.uuid(),
    connectionRevision: revision,
    // Attempts created before 0036 have no credential generation. Restore only archives them.
    credentialGeneration: revision.nullish(),
    setupGeneration: revision,
    issuer: z.url().max(2048),
    appId: text,
    resource: text,
    ownerId: text,
    ownerGeneration: revision.or(z.literal(0)),
    sessionId: text,
    authorityEpoch: hex,
    stateDigest: hex,
    flowDigest: hex,
    bindingId: hex,
    expiresAt: time,
    status: z.enum(["pending", "consumed", "staged", "cancelled"]),
    encrypted: z.string().max(16 * 1024 * 1024),
  })
  .refine((saved) =>
    saved.workspaceId
      ? saved.ownerGeneration === 0 && saved.catalogUpdateId === null
      : saved.ownerGeneration > 0 && saved.credentialGeneration == null,
  );
export const restoredEnrollmentSchema = z.strictObject({
  groupId: z.uuid(),
  generation: revision,
  epoch: hex,
  digest: hex,
  encryptedPassword: z.string().max(4096),
});
export const restoredSessionSchema = z.strictObject({
  id: text,
  expiresAt: time,
  token: text.min(1),
  createdAt: time,
  updatedAt: time,
  ipAddress: text.nullable(),
  userAgent: text.nullable(),
  userId: text,
  ownerGeneration: revision,
  authorityEpoch: hex,
});
export const restoredManagementSchema = z.strictObject({
  id: text,
  digest: hex,
  ownerId: text,
  ownerGeneration: revision,
  authorityEpoch: hex,
  label: z.string().min(1).max(120),
  createdAt: time,
  expiresAt: time,
  revokedAt: time.nullable(),
  lastUsedAt: time.nullable(),
});
export const restoredAccountSchema = z.strictObject({
  id: text,
  accountId: text,
  providerId: z.literal("credential"),
  userId: text,
  accessToken: z.null(),
  refreshToken: z.null(),
  idToken: z.null(),
  accessTokenExpiresAt: z.null(),
  refreshTokenExpiresAt: z.null(),
  scope: z.null(),
  password: z.string().regex(/^[a-f0-9]{32}:[a-f0-9]{128}$/),
  createdAt: time,
  updatedAt: time,
});
export const restoredBootstrapSchema = z.strictObject({
  singleton: z.literal(1),
  digest: hex,
  expiresAt: time,
});
export const restoredPreparedUpdateSchema = z.strictObject({
  saved: restoredConnectionSchema,
  tools: z
    .array(
      z.strictObject({
        name: z.string().max(4096),
        available: z.boolean(),
        fingerprint: text.nullable(),
        reason: text.nullable(),
        valid: z.boolean().optional(),
        definition: z.record(z.string(), z.unknown()).optional(),
      }),
    )
    .max(2000),
  replaceCredential: z.boolean(),
});
export const restoredUpdatePayloadSchema = z.strictObject({
  selection: catalogUpdatePreviewSchema.omit({ secret: true }),
  confirmation: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  expected: restoredConnectionSchema,
  prepared: restoredPreparedUpdateSchema.nullable(),
  snapshot: restorePinSchema,
  execution: z.boolean(),
  sourceGeneration: z.int().nonnegative(),
});

export function camelRestoreRecord(value: unknown) {
  const parsed = z.record(z.string(), z.unknown()).parse(value);
  return Object.fromEntries(
    Object.entries(parsed).map(([key, item]) => {
      return [
        key.replace(/_([a-z])/g, (_match, char: string) => char.toUpperCase()),
        item,
      ];
    }),
  );
}
