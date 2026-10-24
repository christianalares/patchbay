import { z } from "zod";

export const upstreamOAuthSecretValueSchema = z.string().refine((value) => {
  return [...value].every((character) => {
    return character.charCodeAt(0) > 31 && character.charCodeAt(0) !== 127;
  });
}, "OAuth values cannot contain control characters.");
export const upstreamOAuthProtocolValueSchema = upstreamOAuthSecretValueSchema
  .min(1)
  .max(4096)
  .refine((value) => {
    return !value.includes(" ");
  });
const text = upstreamOAuthProtocolValueSchema;
export const upstreamOAuthEndpointSchema = z.strictObject({
  url: z.url().max(2048),
  network: z.enum(["public", "internal"]).default("public"),
  allowLoopbackHttp: z.boolean().default(false),
});
export const upstreamOAuthSetupSchema = z.strictObject({
  appId: text,
  issuer: z.url().max(2048),
  metadataEndpoint: upstreamOAuthEndpointSchema.optional(),
  pkceS256: z.boolean().default(false),
  issuerResponseParameterSupported: z.boolean().default(false),
  resourceMetadataEndpoint: upstreamOAuthEndpointSchema.optional(),
  authorizationEndpoint: upstreamOAuthEndpointSchema,
  tokenEndpoint: upstreamOAuthEndpointSchema,
  registrationEndpoint: upstreamOAuthEndpointSchema.optional(),
  registration: z.enum(["preregistered", "dynamic"]).default("preregistered"),
  clientId: text.optional(),
  clientSecret: text.optional(),
  clientAuthMethod: z.enum([
    "none",
    "client_secret_basic",
    "client_secret_post",
  ]),
  scopes: z.array(text.max(256)).max(64),
  resource: z.url().max(2048).optional(),
  authorizationParameters: z
    .record(
      z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/),
      upstreamOAuthSecretValueSchema.max(512),
    )
    .default({}),
  ignoredCallbackParameters: z
    .array(z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/))
    .max(8)
    .default([]),
});
export const upstreamOAuthConfigureSchema = z.strictObject({
  id: z.uuid(),
  revision: z.int().positive(),
  setup: upstreamOAuthSetupSchema,
});
export const upstreamOAuthStartSchema = z.strictObject({
  id: z.uuid(),
  revision: z.int().positive(),
});
export const upstreamOAuthConfirmSchema = upstreamOAuthStartSchema.extend({
  attemptId: z.uuid(),
  confirmUnverifiedAccount: z.literal(true),
});
export const upstreamOAuthCancelSchema = z.strictObject({
  id: z.uuid(),
  attemptId: z.uuid(),
});
export const upstreamOAuthCompleteSchema = z.strictObject({
  query: z.string().max(8192),
});
export const upstreamOAuthPreviewSchema = z.strictObject({
  attemptId: z.uuid(),
  connectionId: z.uuid(),
  accountVerified: z.literal(false),
  account: z.literal("Unverified account"),
  resource: z.string().nullable(),
  scopes: z.array(z.string()).nullable(),
  requiredScopesMissing: z.boolean(),
  expiresAt: z.number().nullable(),
});
export const upstreamOAuthStartReceiptSchema = z.strictObject({
  attemptId: z.uuid(),
  authorizationUrl: z.url(),
  expiresAt: z.number(),
});
export type UpstreamOAuthSetup = z.infer<typeof upstreamOAuthSetupSchema>;

export const upstreamOAuthFormSchema = z
  .strictObject({ setupJson: z.string().min(2).max(14_000) })
  .superRefine((value, context) => {
    // Synchronous Zod refinement reports JSON parser failures through its context.
    let setup: unknown;
    try {
      setup = JSON.parse(value.setupJson);
    } catch {
      context.addIssue({
        code: "custom",
        path: ["setupJson"],
        message: "Enter valid OAuth setup JSON.",
      });
      return;
    }
    if (!upstreamOAuthSetupSchema.safeParse(setup).success) {
      context.addIssue({
        code: "custom",
        path: ["setupJson"],
        message:
          "Check the issuer, exact endpoints, app credentials and required scopes.",
      });
    }
  });

export const upstreamOAuthConfirmReceiptSchema = z.strictObject({
  connectionId: z.uuid(),
  revision: z.int().positive(),
  applied: z.literal(true),
});
export const upstreamOAuthCancelReceiptSchema = z.strictObject({
  cancelled: z.literal(true),
});
export const upstreamOAuthDisconnectReceiptSchema = z.strictObject({
  revision: z.int().positive(),
  disconnected: z.literal(true),
  remoteRevocation: z.literal("not-requested"),
});
