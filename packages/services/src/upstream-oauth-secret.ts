import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from "node:crypto";
import { OperationError } from "@patchbay/utils";
import { z } from "zod";

export type OAuthSecretBinding = {
  connectionId: string;
  issuer: string;
  appId: string;
  resource: string;
  generation: number;
};
export function upstreamOAuthCredentialKey(
  key: Buffer,
  installationId: string,
) {
  return Buffer.from(
    hkdfSync("sha256", key, installationId, "patchbay-upstream-oauth-v1", 32),
  );
}
export function upstreamOAuthCredentialAad(
  installationId: string,
  purpose: string,
  binding: OAuthSecretBinding,
) {
  return Buffer.from(
    JSON.stringify([
      "patchbay-upstream-oauth-v1",
      installationId,
      purpose,
      binding.connectionId,
      binding.issuer,
      binding.appId,
      binding.resource,
      binding.generation,
    ]),
  );
}
export function upstreamOAuthSecretStore(key: Buffer, installationId: string) {
  const encryptionKey = upstreamOAuthCredentialKey(key, installationId);
  return {
    encrypt(purpose: string, binding: OAuthSecretBinding, value: unknown) {
      const nonce = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", encryptionKey, nonce);
      cipher.setAAD(
        upstreamOAuthCredentialAad(installationId, purpose, binding),
      );
      const encrypted = Buffer.concat([
        cipher.update(JSON.stringify(value)),
        cipher.final(),
      ]);
      return JSON.stringify([
        nonce.toString("base64"),
        encrypted.toString("base64"),
        cipher.getAuthTag().toString("base64"),
      ]);
    },
    decrypt(
      purpose: string,
      binding: OAuthSecretBinding,
      value: string,
    ): unknown {
      const parts = z
        .tuple([z.string(), z.string(), z.string()])
        .parse(JSON.parse(value));
      const decipher = createDecipheriv(
        "aes-256-gcm",
        encryptionKey,
        Buffer.from(parts[0], "base64"),
      );
      decipher.setAAD(
        upstreamOAuthCredentialAad(installationId, purpose, binding),
      );
      decipher.setAuthTag(Buffer.from(parts[2], "base64"));
      const plaintext = Buffer.concat([
        decipher.update(Buffer.from(parts[1], "base64")),
        decipher.final(),
      ]);
      return JSON.parse(plaintext.toString());
    },
  };
}
export function upstreamReconnect() {
  return new OperationError(
    "CONNECTION_REAUTH_REQUIRED",
    "Reconnect this Connection in the Owner dashboard. Its upstream authorization is unavailable; no automatic authorization or retry was attempted.",
  );
}
