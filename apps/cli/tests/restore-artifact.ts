import {
  createCipheriv,
  createDecipheriv,
  createHash,
  hkdfSync,
  randomBytes,
  scrypt,
} from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import Database from "better-sqlite3";
import { z } from "zod";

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
  change: string | ((database: Database.Database) => void),
) {
  const bytes = components[2];
  if (!bytes) {
    throw new Error("Missing database component");
  }
  await writeFile(path, bytes, { flag: "wx", mode: 0o600 });
  const database = new Database(path);
  try {
    if (typeof change === "string") {
      database.exec(change);
    } else {
      change(database);
    }
  } finally {
    database.close();
  }
  components[2] = await readFile(path);
}

function canonicalFaultValue(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalFaultValue).join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    return `{${Object.entries(value)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([name, item]) => {
        return `${JSON.stringify(name)}:${canonicalFaultValue(item)}`;
      })
      .join(",")}}`;
  }
  return JSON.stringify(value);
}
export async function damageRequiredSnapshot(
  components: Buffer[],
  path: string,
  installationId: string,
  location: "applied" | "applied-cache" | "pending" | "history",
  field: "version" | "profile",
) {
  await damageSnapshot(components, path, (database) => {
    function changedSnapshot(value: string) {
      const snapshot = JSON.parse(value);
      const raw = JSON.parse(snapshot.definitionJson);
      if (field === "version") {
        raw.schemaVersion = 2;
        snapshot.definition.schemaVersion = 2;
      } else {
        raw.setups.find(
          (setup: { id: string }) => setup.id === snapshot.setupId,
        ).profile = "future-adapter-v2";
        snapshot.definition.setups.find(
          (setup: { id: string }) => setup.id === snapshot.setupId,
        ).profile = "future-adapter-v2";
      }
      snapshot.definitionJson = canonicalFaultValue(raw);
      snapshot.digest = `sha256:${createHash("sha256")
        .update(canonicalFaultValue(["patchbay.provider-definition.v1", raw]))
        .digest("hex")}`;
      return snapshot;
    }
    if (location === "applied" || location === "applied-cache") {
      const row = z
        .object({ connection_id: z.string(), snapshot: z.string() })
        .parse(
          database
            .prepare(
              "SELECT * FROM connection_catalog ORDER BY connection_id LIMIT 1",
            )
            .get(),
        );
      const snapshot = changedSnapshot(row.snapshot);
      database
        .prepare(
          "UPDATE connection_catalog SET snapshot = ? WHERE connection_id = ?",
        )
        .run(JSON.stringify(snapshot), row.connection_id);
      if (location === "applied-cache") {
        const catalog = z
          .object({ value: z.string() })
          .parse(database.prepare("SELECT value FROM catalog_state").get());
        const state = JSON.parse(catalog.value);
        const collection =
          snapshot.origin === "local"
            ? state.local
            : snapshot.origin === "bundled"
              ? state.bundled
              : state.histories[snapshot.origin].providers;
        const cached = collection[snapshot.providerId];
        cached.definition = snapshot.definition;
        cached.definitionJson = snapshot.definitionJson;
        cached.digest = snapshot.digest;
        database
          .prepare("UPDATE catalog_state SET value = ?")
          .run(JSON.stringify(state));
        database.prepare("DELETE FROM connection_update").run();
      }
      return;
    }
    const archived =
      location === "history"
        ? z
            .object({ id: z.string(), value: z.string() })
            .parse(
              database
                .prepare(
                  "SELECT * FROM restore_history WHERE category = 'connection_update' LIMIT 1",
                )
                .get(),
            )
        : null;
    const original = archived
      ? JSON.parse(archived.value)
      : database.prepare("SELECT * FROM connection_update LIMIT 1").get();
    const row = z
      .object({
        id: z.string(),
        connection_id: z.string(),
        authority_binding: z.string(),
        connection_revision: z.number(),
        encrypted: z.string(),
      })
      .passthrough()
      .parse(original);
    const keyBytes = components[0];
    if (!keyBytes) {
      throw new Error("Missing exported key");
    }
    const derived = Buffer.from(
      hkdfSync(
        "sha256",
        keyBytes,
        installationId,
        "patchbay-upstream-oauth-v1",
        32,
      ),
    );
    const aad = Buffer.from(
      JSON.stringify([
        "patchbay-upstream-oauth-v1",
        installationId,
        `update:${row.id}`,
        row.connection_id,
        "catalog-update",
        row.id,
        row.authority_binding,
        row.connection_revision,
      ]),
    );
    const parts = z
      .tuple([z.string(), z.string(), z.string()])
      .parse(JSON.parse(row.encrypted));
    const decipher = createDecipheriv(
      "aes-256-gcm",
      derived,
      Buffer.from(parts[0], "base64"),
    );
    decipher.setAAD(aad);
    decipher.setAuthTag(Buffer.from(parts[2], "base64"));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(parts[1], "base64")),
      decipher.final(),
    ]);
    const payload = JSON.parse(plaintext.toString());
    payload.snapshot = changedSnapshot(JSON.stringify(payload.snapshot));
    payload.selection.digest = payload.snapshot.digest;
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", derived, nonce);
    cipher.setAAD(aad);
    const encrypted = Buffer.concat([
      cipher.update(JSON.stringify(payload)),
      cipher.final(),
    ]);
    row.encrypted = JSON.stringify([
      nonce.toString("base64"),
      encrypted.toString("base64"),
      cipher.getAuthTag().toString("base64"),
    ]);
    derived.fill(0);
    plaintext.fill(0);
    if (archived) {
      database
        .prepare("UPDATE restore_history SET value = ? WHERE id = ?")
        .run(JSON.stringify(row), archived.id);
    } else {
      database
        .prepare("UPDATE connection_update SET encrypted = ? WHERE id = ?")
        .run(row.encrypted, row.id);
    }
  });
}
