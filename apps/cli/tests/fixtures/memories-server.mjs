// Opt-in integration fixture: run the real sibling Memories modules against a
// newly created local database. No production environment or data is loaded.
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { Readable } from "node:stream";
import { pathToFileURL } from "node:url";

const [source, databaseUrl, port] = process.argv.slice(2);
const target = new URL(databaseUrl);
if (
  !source ||
  !["127.0.0.1", "localhost"].includes(target.hostname) ||
  target.pathname !== "/postgres" ||
  target.username !== "fixture" ||
  target.password !== "" ||
  target.search !== ""
) {
  throw new Error("A local disposable PostgreSQL fixture is required");
}
const require = createRequire(resolve(source, "package.json"));
const { Pool } = require("pg");
const modules = await Promise.all(
  [
    "database",
    "store",
    "attachments",
    "storage",
    "signing",
    "http",
    "config",
  ].map((name) => {
    return import(pathToFileURL(resolve(source, "dist", `${name}.js`)).href);
  }),
);
const [
  { Database },
  { MemoryStore },
  { Attachments },
  { ObjectStorage },
  { LinkSigner },
  { makeServer },
  { loadConfig },
] = modules;
class FixtureStorage extends ObjectStorage {
  objects = new Map();
  async put(key, bytes) {
    const chunks = [];
    if (Buffer.isBuffer(bytes)) {
      chunks.push(bytes);
    } else {
      for await (const chunk of bytes) {
        chunks.push(Buffer.from(chunk));
      }
    }
    this.objects.set(key, Buffer.concat(chunks));
  }
  async get(key) {
    const bytes = this.objects.get(key);
    if (!bytes) {
      throw new Error("Fixture object missing");
    }
    return {
      Body: Readable.from(bytes),
      ContentLength: bytes.length,
      $metadata: {},
    };
  }
  async delete(key) {
    this.objects.delete(key);
  }
}
const name = `patchbay_fixture_${randomBytes(8).toString("hex")}`;
const admin = new Pool({ connectionString: databaseUrl });
target.pathname = `/${name}`;
const database = new Database(target.href);
let server;
let created = false;
const stopped = new Promise((resolveStopped) => {
  process.once("SIGTERM", resolveStopped);
  process.once("disconnect", resolveStopped);
});
try {
  await admin.query(`CREATE DATABASE "${name}"`);
  created = true;
  await database.pool.query("CREATE EXTENSION vector");
  await database.migrate();
  const origin = `http://127.0.0.1:${port}`;
  const config = loadConfig({
    DATABASE_URL: target.href,
    PUBLIC_BASE_URL: origin,
    MEMORIES_READ_TOKEN: "r".repeat(64),
    MEMORIES_WRITE_TOKEN: "w".repeat(64),
    MEMORIES_ADMIN_TOKEN: "a".repeat(64),
    MEMORIES_LINK_SECRET: "l".repeat(64),
    S3_ENDPOINT: "https://example.test",
    S3_BUCKET: "fixture",
    S3_ACCESS_KEY_ID: "fixture",
    S3_SECRET_ACCESS_KEY: "fixture",
  });
  const signer = new LinkSigner(config.MEMORIES_LINK_SECRET, origin);
  const store = new MemoryStore(
    database,
    new Map([[1, randomBytes(32)]]),
    signer,
    async () => [1, ...Array(1023).fill(0)],
  );
  const storage = new FixtureStorage(config);
  server = makeServer(
    config,
    store,
    new Attachments(store, storage),
    () => true,
  );
  server.listen(Number(port), "127.0.0.1");
  await once(server, "listening");
  process.send?.({ ready: true });
  await stopped;
} finally {
  if (server?.listening) {
    server.closeAllConnections();
    await new Promise((resolveClose) => server.close(resolveClose));
  }
  await database.pool.end();
  if (created) {
    await admin.query(`DROP DATABASE "${name}"`);
  }
  await admin.end();
  if (process.connected) {
    process.disconnect();
  }
}
