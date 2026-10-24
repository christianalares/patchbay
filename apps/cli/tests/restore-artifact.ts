import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scrypt,
} from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import Database from "better-sqlite3";

async function key(secret: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(
      secret,
      salt,
      32,
      { N: 131072, r: 8, p: 1, maxmem: 268435456 },
      (error, value) => {
        if (error) {
          reject(error);
        } else {
          resolve(value);
        }
      },
    );
  });
}
// Fault injection transforms only authenticated backup copies, never an active
// installation or its domain rows. This cannot create production bypass state.
export async function transformArtifact(
  input: string,
  output: string,
  secret: string,
  change: (value: {
    manifest: Record<string, unknown>;
    components: Buffer[];
    manifestBytes?: Buffer;
  }) => Promise<void> | void,
) {
  const bytes = await readFile(input);
  const derived = await key(secret, bytes.subarray(12, 28));
  const decipher = createDecipheriv(
    "aes-256-gcm",
    derived,
    bytes.subarray(28, 40),
  );
  decipher.setAAD(bytes.subarray(0, 48));
  decipher.setAuthTag(bytes.subarray(-16));
  const plain = Buffer.concat([
    decipher.update(bytes.subarray(48, -16)),
    decipher.final(),
  ]);
  derived.fill(0);
  const length = plain.readUInt32BE(0);
  const manifest = JSON.parse(plain.subarray(4, length + 4).toString());
  const keyEnd = length + 36;
  const publicationEnd = keyEnd + manifest.components.publication.length;
  const value: {
    manifest: Record<string, unknown>;
    components: Buffer[];
    manifestBytes?: Buffer;
  } = {
    manifest,
    components: [
      plain.subarray(length + 4, keyEnd),
      plain.subarray(keyEnd, publicationEnd),
      plain.subarray(publicationEnd),
    ],
  };
  await change(value);
  const names = ["key", "publication", "database"];
  manifest.components = Object.fromEntries(
    value.components.map((component, index) => {
      return [
        names[index],
        {
          length: component.length,
          sha256: createHash("sha256").update(component).digest("hex"),
        },
      ];
    }),
  );
  const json = value.manifestBytes ?? Buffer.from(JSON.stringify(manifest));
  const prefix = Buffer.alloc(4);
  prefix.writeUInt32BE(json.length);
  const payload = Buffer.concat([prefix, json, ...value.components]);
  const header = Buffer.from(bytes.subarray(0, 48));
  randomBytes(16).copy(header, 12);
  randomBytes(12).copy(header, 28);
  header.writeBigUInt64BE(BigInt(payload.length), 40);
  const next = await key(secret, header.subarray(12, 28));
  const cipher = createCipheriv("aes-256-gcm", next, header.subarray(28, 40));
  cipher.setAAD(header);
  const encrypted = Buffer.concat([
    header,
    cipher.update(payload),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  next.fill(0);
  await writeFile(output, encrypted, { flag: "wx", mode: 0o600 });
}
export async function damageSnapshot(
  components: Buffer[],
  path: string,
  sql: string,
) {
  const bytes = components[2];
  if (!bytes) {
    throw new Error("Missing database component");
  }
  await writeFile(path, bytes, { flag: "wx", mode: 0o600 });
  const database = new Database(path);
  try {
    database.exec(sql);
  } finally {
    database.close();
  }
  components[2] = await readFile(path);
}
