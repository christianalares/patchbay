import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
} from "node:crypto";

export function consumerSecrets(
  key: Buffer,
  installationId: string,
  epoch: string,
) {
  const derive = (purpose: string) =>
    Buffer.from(
      hkdfSync(
        "sha256",
        key,
        installationId,
        `patchbay-consumer-v1:${epoch}:${purpose}`,
        32,
      ),
    );
  const encryptionKey = derive("encryption");
  const indexKey = derive("lookup");
  const binding = (purpose: string, id: string) =>
    JSON.stringify([
      "patchbay-consumer-v1",
      installationId,
      epoch,
      purpose,
      id,
    ]);
  return {
    cookieKey(salt: string) {
      return createHmac("sha256", derive("cookie-signing"))
        .update(salt)
        .digest("base64url");
    },
    index(purpose: string, id: string) {
      return createHmac("sha256", indexKey)
        .update(binding(purpose, id))
        .digest("hex");
    },
    seal(purpose: string, id: string, value: unknown) {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", encryptionKey, iv);
      cipher.setAAD(Buffer.from(binding(purpose, id)));
      const encrypted = Buffer.concat([
        cipher.update(JSON.stringify(value)),
        cipher.final(),
      ]);
      return JSON.stringify([
        iv.toString("base64url"),
        encrypted.toString("base64url"),
        cipher.getAuthTag().toString("base64url"),
      ]);
    },
    open(purpose: string, id: string, value: string): unknown {
      const parts: unknown = JSON.parse(value);
      if (
        !Array.isArray(parts) ||
        parts.length !== 3 ||
        !parts.every((part) => typeof part === "string")
      ) {
        throw new Error("Invalid encrypted state");
      }
      const [iv, encrypted, tag] = parts.map((part: string) =>
        Buffer.from(part, "base64url"),
      );
      if (!iv || !encrypted || !tag) {
        throw new Error("Invalid encrypted state");
      }
      const decipher = createDecipheriv("aes-256-gcm", encryptionKey, iv);
      decipher.setAAD(Buffer.from(binding(purpose, id)));
      decipher.setAuthTag(tag);
      return JSON.parse(
        Buffer.concat([decipher.update(encrypted), decipher.final()]).toString(
          "utf8",
        ),
      ) as unknown;
    },
  };
}
