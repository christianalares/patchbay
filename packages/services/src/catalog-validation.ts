import { createHash, createPublicKey, verify } from "node:crypto";
import {
  catalogRevisionSchema,
  catalogSlugSchema,
  catalogTextSchema,
  providerDefinitionSchema,
} from "@patchbay/contracts";
import { tryCatch } from "@patchbay/utils";
import { z } from "zod";
import { compileOpenapi } from "./openapi-definition.js";
import { parseStrictJson } from "./strict-json.js";

export const capabilities = [
  "mcp-2026-07-28",
  "mcp-2025-11-25",
  "mcp-2025-06-18",
  "mcp-2025-03-26",
  "openapi-3.0",
  "openapi-3.1",
  "oauth-code-s256",
  "oauth-resource-uri-v1",
  "oauth-slack-user-v1",
  "oauth-slack-user-rfc-v1",
];
export function digest(value: string | Buffer) {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}
export function canonical(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonical).join(",")}]`;
  }
  if (typeof value === "object" && value !== null) {
    return `{${Object.keys(value)
      .sort()
      .map(
        (key) => `${JSON.stringify(key)}:${canonical(Reflect.get(value, key))}`,
      )
      .join(",")}}`;
  }
  const scalar = JSON.stringify(value);
  if (scalar === undefined) {
    throw new Error("Invalid JSON scalar");
  }
  return scalar;
}
function decode(value: string, max: number) {
  if (
    !/^[A-Za-z0-9_-]+$/.test(value) ||
    value.length > Math.ceil((max * 4) / 3)
  ) {
    throw new Error("Invalid encoding");
  }
  const bytes = Buffer.from(value, "base64url");
  if (bytes.length > max || bytes.toString("base64url") !== value) {
    throw new Error("Invalid encoding");
  }
  return bytes;
}
export function pinnedKeys(values: string[]) {
  const keys = values.map((value) => {
    const der = decode(value, 512);
    const key = createPublicKey({ key: der, format: "der", type: "spki" });
    if (
      key.type !== "public" ||
      key.asymmetricKeyType !== "ed25519" ||
      !Buffer.from(key.export({ format: "der", type: "spki" })).equals(der)
    ) {
      throw new Error("Invalid public key");
    }
    return { key, keyId: digest(der) };
  });
  if (new Set(keys.map((key) => key.keyId)).size !== keys.length) {
    throw new Error("Duplicate key");
  }
  return keys;
}
const envelopeSchema = z.strictObject({
  formatVersion: z.literal(1),
  payload: z.string(),
  signatures: z
    .array(
      z.strictObject({
        keyId: z.string().regex(/^sha256:[a-f0-9]{64}$/),
        signature: z.string(),
      }),
    )
    .min(1)
    .max(2),
});
const timestamp = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
  .refine((value) => {
    return (
      Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString().replace(".000Z", "Z") === value
    );
  });
const snapshotSchema = z.strictObject({
  schemaVersion: z.literal(1),
  catalogId: catalogSlugSchema,
  sequence: catalogRevisionSchema,
  issuedAt: timestamp,
  expiresAt: timestamp,
  definitions: z.array(z.unknown()).max(256),
  tombstones: z
    .array(
      z.strictObject({
        providerId: catalogSlugSchema,
        revision: catalogRevisionSchema,
        reason: catalogTextSchema,
      }),
    )
    .max(256),
});
const identity = z.object({
  providerId: catalogSlugSchema,
  revision: catalogRevisionSchema,
});
function strict(bytes: Buffer) {
  return parseStrictJson(
    new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes),
    32,
  );
}
export function verifyCatalog(envelope: string, publicKeys: string[]) {
  const parsed = envelopeSchema.parse(strict(Buffer.from(envelope, "utf8")));
  const payload = decode(parsed.payload, 8 * 1024 * 1024);
  const keys = pinnedKeys(publicKeys);
  const signed = Buffer.concat([Buffer.from("patchbay.catalog.v1\0"), payload]);
  const signatures = parsed.signatures.map((signature) => {
    return {
      ...signature,
      bytes: decode(signature.signature, 64),
    };
  });
  if (
    signatures.some((signature) => signature.bytes.length !== 64) ||
    new Set(signatures.map((signature) => signature.keyId)).size !==
      signatures.length
  ) {
    throw new Error("Invalid signature shape");
  }
  const keyIds = keys
    .filter(({ key, keyId }) => {
      return signatures.some((signature) => {
        return (
          signature.keyId === keyId &&
          verify(null, signed, key, signature.bytes)
        );
      });
    })
    .map(({ keyId }) => keyId);
  if (!keyIds.length) {
    throw new Error("Untrusted signature");
  }
  const snapshot = snapshotSchema.parse(strict(payload));
  if (snapshot.definitions.length + snapshot.tombstones.length > 256) {
    throw new Error("Entry bound");
  }
  const identities = snapshot.definitions.map((definition) =>
    identity.parse(definition),
  );
  const all = [...identities, ...snapshot.tombstones];
  if (new Set(all.map(({ providerId }) => providerId)).size !== all.length) {
    throw new Error("Duplicate identity");
  }
  return {
    ...snapshot,
    tombstones: snapshot.tombstones.map((tombstone) => {
      return {
        ...tombstone,
        digest: digest(
          canonical(["patchbay.provider-tombstone.v1", tombstone]),
        ),
      };
    }),
    payloadDigest: digest(payload),
    keyIds,
  };
}
export async function validateDefinition(
  value: unknown,
  validateSchema: (value: unknown, credentialHeader: string | null) => unknown,
) {
  const id = identity.parse(value);
  const definitionJson = canonical(value);
  const definitionDigest = digest(
    canonical(["patchbay.provider-definition.v1", value]),
  );
  const parsed = providerDefinitionSchema.safeParse(value);
  if (!parsed.success) {
    return {
      ...id,
      digest: definitionDigest,
      definitionJson,
      definition: null,
      reason:
        "Unsupported definition schema or setup. Upgrade or request a corrected greater revision.",
    };
  }
  const definition = parsed.data;
  const metadata = {
    ...definition,
    setups: definition.setups.map((setup) => {
      return {
        ...setup,
        target:
          "document" in setup.target
            ? { ...setup.target, document: null }
            : setup.target,
      };
    }),
  };
  if (Buffer.byteLength(JSON.stringify(metadata)) > 128 * 1024) {
    return {
      ...id,
      digest: definitionDigest,
      definitionJson,
      definition: null,
      reason: "Definition metadata exceeds 128 KiB.",
    };
  }
  for (const setup of definition.setups) {
    if (setup.requires.some((required) => !capabilities.includes(required))) {
      return {
        ...id,
        digest: definitionDigest,
        definitionJson,
        definition: null,
        reason:
          "A required adapter capability is unavailable. Upgrade required.",
      };
    }
    if ((setup.profile === "mcp-http-v1") !== "url" in setup.target) {
      return {
        ...id,
        digest: definitionDigest,
        definitionJson,
        definition: null,
        reason: "Target does not match the selected profile.",
      };
    }
    if ("document" in setup.target) {
      const target = setup.target;
      const document = JSON.stringify(target.document);
      if (Buffer.byteLength(document) > 4 * 1024 * 1024) {
        return {
          ...id,
          digest: definitionDigest,
          definitionJson,
          definition: null,
          reason: "Embedded OpenAPI description exceeds 4 MiB.",
        };
      }
      const [profileError] = await tryCatch(async () => {
        const auth = setup.authentication;
        const tools = await compileOpenapi(document, {
          endpoint: target.baseUrl,
          securityScheme: target.securityScheme,
          securitySelections: target.securitySelections,
          credentialType:
            auth.type === "header-key"
              ? "header"
              : auth.type === "oauth-code"
                ? "oauth"
                : auth.type,
          credentialHeader: auth.type === "header-key" ? auth.headerName : null,
          ...(auth.type === "oauth-code"
            ? {
                oauth: {
                  issuer: auth.setup.issuer,
                  authorizationEndpoint: auth.setup.authorizationEndpoint,
                  tokenEndpoint: auth.setup.tokenEndpoint,
                  scopes: auth.setup.scopes,
                },
              }
            : {}),
        });
        let available = false;
        for (const tool of tools) {
          if ("unavailableReason" in tool) {
            continue;
          }
          const [schemaError] = await tryCatch(() => {
            validateSchema(
              tool.inputSchema,
              auth.type === "header-key" ? auth.headerName : null,
            );
            if (tool.outputSchema !== undefined) {
              validateSchema(tool.outputSchema, null);
            }
            if (
              typeof tool.openapi === "object" &&
              tool.openapi !== null &&
              "responses" in tool.openapi &&
              Array.isArray(tool.openapi.responses)
            ) {
              for (const response of tool.openapi.responses) {
                if (
                  typeof response === "object" &&
                  response !== null &&
                  "schema" in response &&
                  response.schema !== undefined
                ) {
                  validateSchema(response.schema, null);
                }
              }
            }
          });
          if (!schemaError) {
            available = true;
            break;
          }
        }
        if (!available) {
          throw new Error("No supported operation/schema");
        }
      });
      if (profileError) {
        return {
          ...id,
          digest: definitionDigest,
          definitionJson,
          definition: null,
          reason:
            "OpenAPI setup is outside the installed profile. Upgrade or correct the definition.",
        };
      }
    }
  }
  return {
    ...id,
    digest: definitionDigest,
    definitionJson,
    definition,
    reason: null,
  };
}
export type ValidatedDefinition = Awaited<
  ReturnType<typeof validateDefinition>
>;
export type VerifiedCatalog = ReturnType<typeof verifyCatalog>;
