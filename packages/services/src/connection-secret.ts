import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from "node:crypto";
import { OperationError, tryCatch } from "@patchbay/utils";
import type { connection } from "./schema.js";

type Binding = Pick<
  typeof connection.$inferSelect,
  | "adapter"
  | "id"
  | "endpoint"
  | "network"
  | "protocolVersion"
  | "credentialType"
  | "headerName"
  | "credentialGeneration"
> & { credentialScopeConnectionId?: string };

export function connectionSecretStore(key: Buffer, installationId: string) {
  const encryptionKey = Buffer.from(
    hkdfSync(
      "sha256",
      key,
      installationId,
      "patchbay-connection-static-credential-v1",
      32,
    ),
  );
  const aad = (binding: Binding) => {
    return Buffer.from(
      JSON.stringify([
        "patchbay-connection-static-credential-v1",
        installationId,
        ...(binding.credentialScopeConnectionId
          ? ["credential-scope", binding.credentialScopeConnectionId]
          : []),
        binding.id,
        ...(binding.adapter === "openapi" ? ["openapi"] : []),
        ...(binding.adapter === "slack-browser" ? ["slack-browser"] : []),
        binding.endpoint,
        binding.network,
        binding.protocolVersion,
        binding.credentialType,
        binding.headerName,
        binding.credentialGeneration,
      ]),
    );
  };
  return {
    encrypt(binding: Binding, secret: string) {
      const nonce = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", encryptionKey, nonce);
      cipher.setAAD(aad(binding));
      const ciphertext = Buffer.concat([
        cipher.update(secret, "utf8"),
        cipher.final(),
      ]);
      return JSON.stringify([
        nonce.toString("base64"),
        ciphertext.toString("base64"),
        cipher.getAuthTag().toString("base64"),
      ]);
    },
    async decrypt(binding: Binding, encrypted: string) {
      const [error, secret] = await tryCatch(() => {
        const parts: unknown = JSON.parse(encrypted);
        if (
          !Array.isArray(parts) ||
          parts.length !== 3 ||
          !parts.every((part) => {
            return typeof part === "string";
          })
        ) {
          throw new Error("Invalid ciphertext");
        }

        const [nonce, ciphertext, tag] = parts.map((part) => {
          return Buffer.from(part, "base64");
        });

        if (!nonce || !ciphertext || !tag) {
          throw new Error("Invalid ciphertext");
        }

        const decipher = createDecipheriv("aes-256-gcm", encryptionKey, nonce);
        decipher.setAAD(aad(binding));
        decipher.setAuthTag(tag);
        return Buffer.concat([
          decipher.update(ciphertext),
          decipher.final(),
        ]).toString("utf8");
      });

      if (error) {
        throw new OperationError(
          "CREDENTIAL_UNAVAILABLE",
          "The Connection credential cannot be read. Restore matching installation state or replace the credential.",
        );
      }

      return secret;
    },
  };
}
