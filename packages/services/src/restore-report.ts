import { z } from "zod";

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
    reviewedRevision: z.int().nonnegative().nullable(),
    minimumSequence: z.int().nonnegative(),
    providerFloors: z.record(z.string().max(80), z.int().positive()),
  }),
  limits: z.array(z.string()),
});
export type RestoreReport = z.infer<typeof restoreReportSchema>;
