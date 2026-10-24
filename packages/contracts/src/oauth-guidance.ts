import { z } from "zod";

const plainText = z
  .string()
  .min(1)
  .max(2000)
  .refine((value) => {
    return [...value].every((character) => {
      const code = character.charCodeAt(0);
      return code === 9 || code === 10 || (code > 31 && code !== 127);
    });
  });
const identifier = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,79}$/);
export const oauthGuidanceLinkSchema = z.strictObject({
  label: z.string().min(1).max(120),
  url: z
    .url()
    .max(2048)
    .refine((value) => {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password;
    }),
});
export const oauthGuidanceValueSchema = z.enum([
  "origin",
  "callback",
  "clientId",
  "scopes",
]);
const itemSchema = z.strictObject({
  id: identifier,
  text: plainText,
  values: z.array(oauthGuidanceValueSchema).max(4).default([]),
  documentation: oauthGuidanceLinkSchema.optional(),
});
export const oauthGuidanceContentsSchema = z
  .strictObject({
    prerequisites: z.array(itemSchema).max(32),
    steps: z.array(itemSchema).max(32),
    caveats: z.array(plainText).max(32).default([]),
    documentation: z.array(oauthGuidanceLinkSchema).max(10).default([]),
  })
  .superRefine((value, context) => {
    const items = [...value.prerequisites, ...value.steps];
    if (
      items.length > 32 ||
      new Set(items.map((item) => item.id)).size !== items.length
    ) {
      context.addIssue({
        code: "custom",
        message: "Use at most 32 uniquely identified prerequisites and steps.",
      });
    }
  });

export const oauthGuidanceSchema = oauthGuidanceContentsSchema.safeExtend({
  alternativeId: identifier,
});

export const oauthGuidanceResolvedItemSchema = z.strictObject({
  id: z.string(),
  text: z.string(),
  documentation: oauthGuidanceLinkSchema.optional(),
});
