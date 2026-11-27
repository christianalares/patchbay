import { z } from "zod";
import { catalogDigestSchema, catalogSourceSchema } from "./catalog.js";
import { upstreamOAuthPublicSetupSchema } from "./upstream-oauth.js";

export const restoreGroupReviewSchema = z.strictObject({
  id: z.uuid(),
  revision: z.int().positive(),
  currentPassword: z.string().min(1).max(128),
  confirm: z.literal(true),
});
export const restoreConnectionReviewSchema = restoreGroupReviewSchema.extend({
  endpoint: z.string().max(2048),
  network: z.enum(["public", "internal"]),
  account: z.string().max(2000),
  resource: z.string().max(2048),
  oauthSetup: upstreamOAuthPublicSetupSchema.nullable().optional(),
});
export const restoreWorkspaceConnectionReviewSchema = z.strictObject({
  id: z.uuid(),
  revision: z.int().positive(),
  bindingDigest: catalogDigestSchema,
});
export const restoreStoppedWorkspaceReviewSchema = z.strictObject({
  workspaceId: z.uuid(),
  acknowledgment: catalogDigestSchema.optional(),
});

export const restoredGrantSelectionsSchema = z.record(
  z.uuid(),
  z.strictObject({
    selectedFingerprint: z.string().regex(/^sha256:[a-f0-9]{64}$/),
    selectedRevision: z.int().positive(),
  }),
);
const restoredWorkspaceGrantSchema = z.strictObject({
  connectionId: z.uuid(),
  subjectId: z.string().min(1).max(128),
  subjectKind: z.enum(["member", "bot"]),
  mode: z.enum(["all", "selected", "read-only"]),
  selections: restoredGrantSelectionsSchema,
});
const archivedPersonalBotGrantSchema = restoredWorkspaceGrantSchema
  .pick({ mode: true, selections: true })
  .extend({ id: z.uuid(), name: z.string().min(1).max(100) });
const archivedProviderBindingSchema = z.strictObject({
  scopeId: z.uuid().nullable(),
  label: z.string().min(1).max(100),
  issuer: z.string().min(1).max(2048).optional(),
  resource: z.string().min(1).max(2048).optional(),
  subject: z.string().min(1).max(2048).optional(),
  attestedResource: z.string().min(1).max(2048).optional(),
});
const archivedWorkspaceConnectionEvidenceSchema = z.strictObject({
  workspaceId: z.uuid(),
  providerBindings: z.array(archivedProviderBindingSchema).max(8),
  personalBotGrants: z.array(archivedPersonalBotGrantSchema).optional(),
});
export type ArchivedWorkspaceConnectionEvidence = z.infer<
  typeof archivedWorkspaceConnectionEvidenceSchema
>;
export const restoredWorkspacePolicySchema = z.strictObject({
  id: z.uuid(),
  name: z.string().min(1).max(100),
  state: z.enum(["review-required", "reviewed"]),
  members: z.array(
    z.strictObject({
      id: z.string().min(1).max(128),
      userId: z.string().min(1).max(128),
      email: z.email(),
      role: z.enum(["owner", "admin", "member"]),
    }),
  ),
  bots: z.array(
    z.strictObject({ id: z.uuid(), name: z.string().min(1).max(100) }),
  ),
  connections: z.array(
    z.strictObject({
      id: z.uuid(),
      name: z.string().min(1).max(100),
      tools: z.array(
        z.strictObject({
          id: z.uuid(),
          name: z.string().min(1).max(4096),
          classification: z.enum(["unknown", "read-only", "mutating"]),
          available: z.boolean(),
        }),
      ),
    }),
  ),
  grants: z.array(restoredWorkspaceGrantSchema),
});
export type RestoredWorkspacePolicy = z.infer<
  typeof restoredWorkspacePolicySchema
>;
export const restoreCatalogReviewSchema = z.strictObject({
  revision: z.int().nonnegative(),
  source: catalogSourceSchema,
  keyIds: z.array(catalogDigestSchema).min(1).max(2),
  currentPassword: z.string().min(1).max(128),
  acknowledgeUnknownPostBackupRevocations: z.literal(true),
  minimumSequence: z.int().nonnegative(),
  providerFloors: z.record(
    z.string().regex(/^[a-z0-9][a-z0-9._-]{0,79}$/),
    z.int().positive(),
  ),
});
export const restoreReviewSchema = z.discriminatedUnion("kind", [
  restoreGroupReviewSchema.extend({ kind: z.literal("group") }),
  restoreConnectionReviewSchema.extend({ kind: z.literal("connection") }),
  restoreCatalogReviewSchema.extend({ kind: z.literal("catalog") }),
]);

export const restoreReviewFormSchema = z.strictObject({
  currentPassword: restoreGroupReviewSchema.shape.currentPassword,
  confirm: z.boolean().refine((value) => {
    return restoreGroupReviewSchema.shape.confirm.safeParse(value).success;
  }, "Confirm your review before continuing."),
  minimumSequence: restoreCatalogReviewSchema.shape.minimumSequence,
  providerFloors: z
    .string()
    .max(65536)
    .refine((value) => {
      try {
        return restoreCatalogReviewSchema.shape.providerFloors.safeParse(
          JSON.parse(value),
        ).success;
      } catch {
        return false;
      }
    }, "Enter a JSON object of provider IDs and independently known minimum revisions."),
});

const catalogFloorsSchema = z.strictObject({
  minimumSequence: z.int().nonnegative(),
  providerFloors: z.record(z.string().max(80), z.int().positive()),
});

export const restoreReportSchema = z.strictObject({
  version: z.literal(1),
  installationId: z.uuid(),
  exportTime: z.iso.datetime(),
  restoredAt: z.iso.datetime(),
  sourceOrigin: z.string(),
  destinationOrigin: z.string(),
  changedOrigin: z.boolean(),
  resetCounts: z.record(z.string(), z.int().nonnegative()),
  owner: z.enum(["new-login-required", "setup-required"]),
  collaborative: z
    .strictObject({
      operator: z.literal("local-setup-required"),
      workspaces: z.array(restoredWorkspacePolicySchema),
    })
    .optional(),
  clients: z.literal("new-registration-and-authorization-required"),
  groups: z.array(
    z.strictObject({
      id: z.uuid(),
      name: z.string(),
      revision: z.int().positive(),
      state: z.enum(["review-required", "reviewed"]),
      policy: z.array(
        z.strictObject({
          connectionId: z.uuid(),
          mode: z.enum(["all", "selected", "read-only"]),
          blockedToolIds: z.array(z.uuid()),
          selectedToolIds: z.array(z.uuid()),
        }),
      ),
    }),
  ),
  connections: z.array(
    z.strictObject({
      id: z.uuid(),
      name: z.string(),
      category: z.enum(["static-binding-and-test", "oauth-fresh-consent"]),
      state: z.enum([
        "review-required",
        "test-required",
        "consent-required",
        "repaired",
      ]),
      endpoint: z.string(),
      network: z.string(),
      account: z.string(),
      resource: z.string(),
      issuer: z.string().nullable(),
      appId: z.string().nullable(),
      oldCallback: z.string().nullable(),
      newCallback: z.string().nullable(),
      coupling: z.string(),
      oauthSetup: upstreamOAuthPublicSetupSchema.nullable(),
      workspaceEvidence: archivedWorkspaceConnectionEvidenceSchema.optional(),
    }),
  ),
  catalog: z.strictObject({
    state: z.enum([
      "unconfigured",
      "restored-unverified-current",
      "refresh-required",
      "repaired",
    ]),
    uncertainty: z.string(),
    retainedFloors: z
      .record(z.string().max(80), catalogFloorsSchema)
      .default({}),
    reviewedRevision: z.int().nonnegative().nullable(),
    minimumSequence: z.int().nonnegative(),
    providerFloors: z.record(z.string().max(80), z.int().positive()),
    source: catalogSourceSchema.nullable(),
    keyIds: z.array(catalogDigestSchema).max(2),
  }),
  limits: z.array(z.string()),
});
export type RestoreReport = z.infer<typeof restoreReportSchema>;
