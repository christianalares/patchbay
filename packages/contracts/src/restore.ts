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
  confirm: z
    .boolean()
    .refine(
      (value) =>
        restoreGroupReviewSchema.shape.confirm.safeParse(value).success,
      "Confirm your review before continuing.",
    ),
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
