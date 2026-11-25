import { once } from "node:events";
import {
  access,
  chmod,
  link,
  mkdir,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { createConnection, createServer } from "node:net";
import { join } from "node:path";
import { failureSchema } from "@patchbay/contracts";
import { tryCatch } from "@patchbay/utils";
import Database from "better-sqlite3";
import { expect, test } from "./installation.js";

test("the dashboard and CLI inspect the same ready installation requiring setup", async ({
  installation,
  page,
}) => {
  const server = installation.serve();
  await server.ready();
  const status = await installation.status();
  expect(status).toEqual({
    ready: true,
    setup: "required",
    installationId: expect.any(String),
    createdAt: expect.any(String),
  });

  const result = await installation
    .launch(["status", "--url", installation.url, "--json"])
    .result();
  expect(result.code).toBe(0);
  expect(result.stderr).toBe("");
  expect(JSON.parse(result.stdout)).toEqual(status);

  await page.goto(installation.url);
  await expect(
    page.getByRole("heading", { name: "Installation status" }),
  ).toBeVisible();
  await expect(page.getByText("Ready", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Owner setup required", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(status.installationId, { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(status.createdAt, { exact: true })).toBeVisible();

  const exit = await server.stop();
  expect(exit[0]).toBe(0);
});

test("blank data directories and malformed listen hosts fail before creating installation state", async ({
  installation,
}) => {
  for (const args of [
    ["--data-dir", ""],
    ["--data-dir", "   "],
    ["--host", "", "--origin", "https://patchbay.example"],
    ["--host", "not/a/host", "--origin", "https://patchbay.example"],
  ]) {
    const result = await installation.serve(args).result();
    expect(result.code).toBe(1);
    expect(JSON.parse(result.stderr).error.code).toBe("CONFIG_INVALID");
    await expect(access(installation.dataDir)).rejects.toThrow();
  }
});

test("a first startup interrupted by a disk write failure can restart without a backup", async ({
  installation,
}) => {
  // Permit small key/metadata files, but deny SQLite growth at the OS process boundary.
  await installation.prepareWriteFault();
  const failed = await installation.serve([], true).result();
  expect(failed.code).not.toBe(0);
  await expect(
    access(join(installation.dataDir, "patchbay.sqlite")),
  ).rejects.toThrow();
  const key = await readFile(join(installation.dataDir, "installation.key"));

  const recovered = installation.serve();
  await recovered.ready();
  const status = await installation.status();
  expect(
    await readFile(join(installation.dataDir, "installation.key")),
  ).toEqual(key);
  await recovered.stop();
  const restarted = installation.serve();
  await restarted.ready();
  expect(await installation.status()).toEqual(status);
});

test("interrupted key, migration, insertion, and database publication recover the intended installation", async ({
  installation,
}) => {
  // Nine cold starts and stopped-server recoveries share this test's budget.
  // Keep each individual readiness observation at the normal five seconds.
  test.setTimeout(90_000);
  await installation.prepareWriteFault();
  const interrupted = await installation.serve([], true).result();
  expect(interrupted.code).not.toBe(0);
  // Capture real authenticated first-initialization metadata before it reaches readiness.
  const publication = await readFile(
    join(installation.dataDir, "installation-state.json"),
  );
  const source = installation.serve();
  await source.ready();
  const original = await installation.status();
  await source.stop();
  const key = await readFile(join(installation.dataDir, "installation.key"));
  const snapshot = await readFile(
    join(installation.dataDir, "patchbay.sqlite"),
  );

  for (const phase of [
    "before-key-publication",
    "before-migrations",
    "before-installation-insert",
    "after-database-publication",
  ]) {
    const dataDir = join(installation.directory, phase);
    await mkdir(dataDir, { mode: 0o700 });
    await writeFile(join(dataDir, "installation-state.json"), publication, {
      mode: 0o600,
    });
    const keyName =
      phase === "before-key-publication"
        ? "installation-key-initializing"
        : "installation.key";
    await writeFile(join(dataDir, keyName), key, { mode: 0o600 });
    const databaseName =
      phase === "after-database-publication"
        ? "patchbay.sqlite"
        : "installation-initializing.sqlite";
    const staged = join(dataDir, databaseName);
    await writeFile(
      staged,
      phase === "before-migrations" || phase === "before-key-publication"
        ? Buffer.alloc(0)
        : snapshot,
      { mode: 0o600 },
    );

    if (phase === "before-installation-insert") {
      // Operator crash fixture: migrations committed but the installation was never published.
      const partial = new Database(staged);
      partial.exec("DELETE FROM installation");
      partial.close();
    }

    const recovered = installation.serve(["--data-dir", dataDir]);
    await recovered.ready();
    const status = await installation.status();
    expect(status).toEqual(original);
    await recovered.stop();
    const restarted = installation.serve(["--data-dir", dataDir]);
    await restarted.ready();
    expect(await installation.status()).toEqual(status);
    await restarted.stop();
  }
});

test("a lost established database fails closed until its matching snapshot is restored", async ({
  installation,
}) => {
  const initial = installation.serve();
  await initial.ready();
  const before = await installation.status();
  await initial.stop();
  const databasePath = join(installation.dataDir, "patchbay.sqlite");
  const keyPath = join(installation.dataDir, "installation.key");
  const snapshot = await readFile(databasePath);
  const key = await readFile(keyPath);
  await rm(databasePath);

  const result = await installation.serve().result();
  expect(result.code).toBe(1);
  const body: unknown = JSON.parse(result.stderr);
  const failure = failureSchema.parse(body);
  expect(failure.error.code).toBe("STATE_INCOMPLETE");
  expect(failure.error.message).toContain("matching");
  expect(failure.error.message).toContain("backup");
  await expect(access(databasePath)).rejects.toThrow();
  expect(await readFile(keyPath)).toEqual(key);

  await writeFile(databasePath, snapshot, { mode: 0o600 });
  const recovered = installation.serve();
  await recovered.ready();
  expect(await installation.status()).toEqual(before);
});

test("a valid legacy database upgrades while legacy key-only state requires recovery", async ({
  installation,
}) => {
  const initial = installation.serve();
  await initial.ready();
  const before = await installation.status();
  await initial.stop();
  const publicationPath = join(installation.dataDir, "installation-state.json");
  const databasePath = join(installation.dataDir, "patchbay.sqlite");
  const keyPath = join(installation.dataDir, "installation.key");
  const database = await readFile(databasePath);
  const key = await readFile(keyPath);
  // Simulate the previous release, which had a valid database/key but no publication record.
  await rm(publicationPath);
  const upgraded = installation.serve();
  await upgraded.ready();
  expect(await installation.status()).toEqual(before);
  await upgraded.stop();

  // The same old key without its database could be an established installation: fail closed.
  await rm(publicationPath);
  await rm(databasePath);
  const result = await installation.serve().result();
  expect(result.code).toBe(1);
  const body: unknown = JSON.parse(result.stderr);
  expect(failureSchema.parse(body).error.code).toBe("STATE_INCOMPLETE");
  await expect(access(databasePath)).rejects.toThrow();
  await expect(access(publicationPath)).rejects.toThrow();
  expect(await readFile(keyPath)).toEqual(key);

  await writeFile(databasePath, database, { mode: 0o600 });
  const restored = installation.serve();
  await restored.ready();
  expect(await installation.status()).toEqual(before);
});

test("publication metadata rejects corrupt or foreign state and a mismatched database", async ({
  installation,
}) => {
  const initial = installation.serve();
  await initial.ready();
  const before = await installation.status();
  await initial.stop();
  const publicationPath = join(installation.dataDir, "installation-state.json");
  const databasePath = join(installation.dataDir, "patchbay.sqlite");
  const original = await readFile(publicationPath);
  const database = await readFile(databasePath);
  const keyPath = join(installation.dataDir, "installation.key");
  const key = await readFile(keyPath);
  const foreignDir = join(installation.directory, "foreign-state");
  const foreign = installation.serve(["--data-dir", foreignDir]);
  await foreign.ready();
  await foreign.stop();
  const foreignPublication = await readFile(
    join(foreignDir, "installation-state.json"),
  );

  for (const damaged of [
    Buffer.from("invalid publication record"),
    foreignPublication,
  ]) {
    await writeFile(publicationPath, damaged);
    const result = await installation.serve().result();
    expect(result.code).toBe(1);
    const body: unknown = JSON.parse(result.stderr);
    expect(failureSchema.parse(body).error.code).toBe("STATE_INCOMPLETE");
    expect(await readFile(publicationPath)).toEqual(damaged);
    expect(await readFile(databasePath)).toEqual(database);
    expect(await readFile(keyPath)).toEqual(key);
  }

  await writeFile(publicationPath, original);
  // Operator fault injection: even a key-compatible DB must match the published identity.
  const damagedDatabase = new Database(databasePath);
  damagedDatabase.exec(
    "UPDATE installation SET created_at = '2026-01-01T00:00:00.000Z'",
  );
  damagedDatabase.close();
  const mismatched = await installation.serve().result();
  expect(mismatched.code).toBe(1);
  const body: unknown = JSON.parse(mismatched.stderr);
  expect(failureSchema.parse(body).error.code).toBe("STATE_INCOMPLETE");
  expect(await readFile(publicationPath)).toEqual(original);

  await writeFile(databasePath, database);
  const recovered = installation.serve();
  await recovered.ready();
  expect(await installation.status()).toEqual(before);
});

test("a corrupt database fails with recovery guidance and is never reset", async ({
  installation,
}) => {
  const server = installation.serve();
  await server.ready();
  const before = await installation.status();
  await server.stop();
  const path = join(installation.dataDir, "patchbay.sqlite");
  const original = await readFile(path);
  const damaged = Buffer.from("not a SQLite database");
  await writeFile(path, damaged);
  const result = await installation.serve().result();
  expect(result.code).toBe(1);
  expect(JSON.parse(result.stderr).error.code).toBe("STATE_INCOMPATIBLE");
  expect(await readFile(path)).toEqual(damaged);

  await writeFile(path, original);
  const recovered = installation.serve();
  await recovered.ready();
  expect(await installation.status()).toEqual(before);
});

test("status reports unreachable or failed servers as structured failures without echoing their bodies", async ({
  installation,
}) => {
  const unavailable = await installation
    .launch(["status", "--url", installation.url, "--json"])
    .result();
  expect(unavailable.code).toBe(1);
  expect(unavailable.stdout).toBe("");
  expect(JSON.parse(unavailable.stderr).error.code).toBe("STATUS_UNAVAILABLE");

  const failed = createHttpServer((_request, response) => {
    response.writeHead(503, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        ready: true,
        setup: "required",
        installationId: "123e4567-e89b-42d3-a456-426614174000",
        createdAt: "2026-10-23T00:00:00.000Z",
        secret: "upstream-private-body",
      }),
    );
  });
  failed.listen(installation.port, "127.0.0.1");
  await once(failed, "listening");

  try {
    const result = await installation
      .launch(["status", "--url", installation.url, "--json"])
      .result();
    expect(result.code).toBe(1);
    expect(result.stdout).toBe("");
    expect(JSON.parse(result.stderr).error.code).toBe("STATUS_UNAVAILABLE");
    expect(result.stderr).not.toContain("upstream-private-body");
  } finally {
    failed.close();
    await once(failed, "close");
  }
});

test("incompatible migration history is refused and the valid snapshot remains recoverable", async ({
  installation,
}) => {
  const server = installation.serve();
  await server.ready();
  const before = await installation.status();
  await server.stop();
  const path = join(installation.dataDir, "patchbay.sqlite");
  const original = await readFile(path);

  // Operator fault injection, not a database assertion: simulate a newer release and edited history.
  for (const damage of [
    "UPDATE __drizzle_migrations SET created_at = 9999999999999",
    "UPDATE __drizzle_migrations SET hash = 'changed'",
    "DELETE FROM __drizzle_migrations",
  ]) {
    const database = new Database(path);
    database.exec(damage);
    database.close();
    const result = await installation.serve().result();
    expect(result.code).toBe(1);
    expect(JSON.parse(result.stderr).error.code).toBe("STATE_INCOMPATIBLE");
    await writeFile(path, original);
  }

  const recovered = installation.serve();
  await recovered.ready();
  expect(await installation.status()).toEqual(before);
});

test("a busy port returns a safe failure and the installation can start after it is released", async ({
  installation,
}) => {
  const initial = installation.serve();
  await initial.ready();
  const before = await installation.status();
  await initial.stop();
  const occupant = createServer();
  occupant.listen(installation.port, "127.0.0.1");
  await once(occupant, "listening");

  try {
    const result = await installation.serve().result();
    expect(result.code).toBe(1);
    expect(JSON.parse(result.stderr).error).toEqual({
      code: "LISTEN_FAILED",
      message:
        "Could not listen on the configured host/port. Stop the process using that port, choose --port, or check --host and local permissions.",
    });
  } finally {
    occupant.close();
    await once(occupant, "close");
  }

  const recovered = installation.serve();
  await recovered.ready();
  expect(await installation.status()).toEqual(before);
});

test("insecure or symlinked storage is refused without changing the referenced file", async ({
  installation,
}) => {
  const server = installation.serve();
  await server.ready();
  await server.stop();
  await chmod(installation.dataDir, 0o755);
  const insecure = await installation.serve().result();
  expect(insecure.code).toBe(1);
  expect(JSON.parse(insecure.stderr).error.code).toBe("STORAGE_UNSAFE");
  await chmod(installation.dataDir, 0o700);

  const external = join(installation.directory, "external-key");
  await writeFile(external, Buffer.alloc(32, 9), { mode: 0o600 });
  const keyPath = join(installation.dataDir, "installation.key");
  const key = await readFile(keyPath);
  await rm(keyPath);
  await symlink(external, keyPath);
  const linked = await installation.serve().result();
  expect(linked.code).toBe(1);
  expect(JSON.parse(linked.stderr).error.code).toBe("STORAGE_UNSAFE");
  expect(await readFile(external)).toEqual(Buffer.alloc(32, 9));

  await rm(keyPath);
  await writeFile(keyPath, key, { mode: 0o600 });
  const recovered = installation.serve();
  await recovered.ready();
});

test("publication files reject unsafe permissions, symlinks, and hardlinks before changing state", async ({
  installation,
}) => {
  const initial = installation.serve();
  await initial.ready();
  const before = await installation.status();
  await initial.stop();
  const publicationPath = join(installation.dataDir, "installation-state.json");
  const original = await readFile(publicationPath);
  const external = join(installation.directory, "external-publication");
  await writeFile(external, original, { mode: 0o600 });

  for (const name of [
    "installation-state.json",
    "installation-state-initializing.json",
  ]) {
    const path = join(installation.dataDir, name);
    await rm(path, { force: true });

    for (const createLink of [symlink, link]) {
      await createLink(external, path);
      const result = await installation.serve().result();
      expect(result.code).toBe(1);
      const body: unknown = JSON.parse(result.stderr);
      expect(failureSchema.parse(body).error.code).toBe("STORAGE_UNSAFE");
      expect(await readFile(external)).toEqual(original);
      await rm(path);
    }

    await writeFile(path, original, { mode: 0o644 });
    const insecure = await installation.serve().result();
    expect(insecure.code).toBe(1);
    const body: unknown = JSON.parse(insecure.stderr);
    expect(failureSchema.parse(body).error.code).toBe("STORAGE_UNSAFE");
    await rm(path);
    await writeFile(publicationPath, original, { mode: 0o600 });
  }

  const recovered = installation.serve();
  await recovered.ready();
  expect(await installation.status()).toEqual(before);
});

test("installation storage is private to its host account", async ({
  installation,
}) => {
  const server = installation.serve();
  await server.ready();
  const directory = await stat(installation.dataDir);
  expect(directory.mode & 0o777).toBe(0o700);

  for (const name of await readdir(installation.dataDir)) {
    const file = await stat(join(installation.dataDir, name));
    expect(file.mode & 0o777, name).toBe(0o600);
  }
});

test("non-loopback serving needs no advertised origin and rejects invalid origin configuration safely", async ({
  installation,
}) => {
  const cases = [
    ["--origin", "http://private-password@example.com"],
    ["--origin", "https://example.com/callback"],
    ["--origin", "ftp://example.com"],
  ];

  for (const args of cases) {
    const result = await installation.serve(args).result();
    expect(result.code).toBe(1);
    const failure = JSON.parse(result.stderr).error;
    expect(failure.code).toBe("CONFIG_INVALID");
    expect(failure.message).toContain("origin");
    expect(result.stderr).not.toContain("private-password");
    await expect(access(installation.dataDir)).rejects.toThrow();
  }

  const server = installation.serve(["--host", "0.0.0.0"]);
  await server.ready();
});

test("invalid Activity proxy addresses fail before creating durable state", async ({
  installation,
}) => {
  for (const proxies of [
    "",
    "localhost",
    "127.0.0.0/8",
    "127.0.0.1,secret-canary",
    "fe80::1%en0",
    Array(33).fill("127.0.0.1").join(","),
  ]) {
    const result = await installation
      .serve(["--activity-trusted-proxies", proxies])
      .result();
    expect(result.code).toBe(1);
    const failure = JSON.parse(result.stderr).error;
    expect(failure.code).toBe("CONFIG_INVALID");
    expect(failure.message).toContain("activity-trusted-proxies");
    expect(result.stderr).not.toContain("secret-canary");
    await expect(access(installation.dataDir)).rejects.toThrow();
  }
});

test("one active server owns a data directory even when another requests a different port", async ({
  installation,
}) => {
  const owner = installation.serve();
  await owner.ready();
  const before = await installation.status();

  const second = await installation
    .serve([
      "--port",
      String(installation.port === 65535 ? 65534 : installation.port + 1),
    ])
    .result();
  expect(second.code).toBe(1);
  expect(JSON.parse(second.stderr).error).toEqual({
    code: "INSTALLATION_BUSY",
    message:
      "This installation is already in use. Stop its server before offline changes, or select another --data-dir.",
  });
  expect(await installation.status()).toEqual(before);

  // Terminate the server process abruptly. Kernel locks must recover without a stale-lock override.
  await owner.stop("SIGKILL");
  const recovered = installation.serve();
  await recovered.ready();
  expect(await installation.status()).toEqual(before);
});

test("a mismatched or corrupt key fails closed and restoring the key recovers the installation", async ({
  installation,
}) => {
  const server = installation.serve();
  await server.ready();
  const before = await installation.status();
  await server.stop();
  const path = join(installation.dataDir, "installation.key");
  const original = await readFile(path);

  for (const replacement of [Buffer.alloc(32, 7), Buffer.from("corrupt")]) {
    await writeFile(path, replacement);
    const result = await installation.serve().result();
    expect(result.code).toBe(1);
    expect(JSON.parse(result.stderr).error.code).toBe("KEY_UNAVAILABLE");
    expect(result.stderr).not.toContain(replacement.toString("hex"));
  }

  await writeFile(path, original);
  const recovered = installation.serve();
  await recovered.ready();
  expect(await installation.status()).toEqual(before);
});

test("an existing database never gets a replacement for a lost installation key", async ({
  installation,
}) => {
  const server = installation.serve();
  await server.ready();
  await server.stop();
  await rm(join(installation.dataDir, "installation.key"), { force: true });

  const result = await installation.serve().result();
  expect(result.code).toBe(1);
  expect(JSON.parse(result.stderr).error).toEqual({
    code: "KEY_UNAVAILABLE",
    message:
      "The installation key is missing or invalid. Restore the matching key or a complete backup; no replacement key was generated.",
  });
  await expect(
    access(join(installation.dataDir, "installation.key")),
  ).rejects.toThrow();
});

test("invalid ports fail with repair guidance before creating durable state", async ({
  installation,
}) => {
  for (const port of ["banana", "0", "65536", "1.5"]) {
    const result = await installation.serve(["--port", port]).result();
    expect(result.code).toBe(1);
    expect(JSON.parse(result.stderr)).toEqual({
      error: {
        code: "CONFIG_INVALID",
        message:
          "Port must be an integer from 1 to 65535. Set --port or PATCHBAY_PORT.",
      },
    });
    await expect(access(installation.dataDir)).rejects.toThrow();
  }
});

test("a restart reuses the durable installation instead of creating another", async ({
  installation,
}) => {
  const first = installation.serve();
  await first.ready();
  const before = await installation.status();
  await first.stop();

  const restarted = installation.serve();
  await restarted.ready();
  expect(await installation.status()).toEqual(before);
});

test("shutdown is bounded with incomplete HTTP headers and restart preserves the installation", async ({
  installation,
}) => {
  const server = installation.serve();
  await server.ready();
  const before = await installation.status();
  const client = createConnection(installation.port, "127.0.0.1");
  await once(client, "connect");
  client.write("GET / HTTP/1.1\r\nHost: localhost\r\n");
  // Let the server process another public request after the partial headers.
  expect(await installation.status()).toEqual(before);
  let deadline: ReturnType<typeof setTimeout> | undefined;

  try {
    const exit = await Promise.race([
      server.stop(),
      new Promise<never>((_resolve, reject) => {
        deadline = setTimeout(() => {
          reject(new Error("Shutdown did not finish within seven seconds"));
        }, 7_000);
      }),
    ]);
    expect(exit).toEqual([0, null]);
  } finally {
    clearTimeout(deadline);
    client.destroy();
  }

  const restarted = installation.serve();
  await restarted.ready();
  expect(await installation.status()).toEqual(before);
});

test("shutdown drains an existing request while keeping installation ownership", async ({
  installation,
}) => {
  const server = installation.serve();
  await server.ready();
  const before = await installation.status();
  const client = createConnection(installation.port, "127.0.0.1");
  await once(client, "connect");
  let response = "";
  client.on("data", (data) => {
    response += data;
  });
  const received = tryCatch(() => once(client, "end"));
  client.write(
    "GET /api/installation/status HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n",
  );
  expect(await installation.status()).toEqual(before);

  try {
    const stopped = server.stop("SIGINT");
    await expect
      .poll(async () => {
        const probe = createConnection(installation.port, "127.0.0.1");
        const [error] = await tryCatch(() => once(probe, "connect"));
        probe.destroy();
        return error !== null;
      })
      .toBe(true);

    const contender = await installation.serve().result();
    expect(contender.code).toBe(1);
    const failureBody: unknown = JSON.parse(contender.stderr);
    const failure = failureSchema.parse(failureBody);
    expect(failure.error.code).toBe("INSTALLATION_BUSY");
    expect(client.destroyed).toBe(false);

    client.end("\r\n");
    const [responseError] = await received;
    expect(responseError).toBeNull();
    expect(response).toContain("HTTP/1.1 200");
    expect(response).toContain(JSON.stringify(before));
    expect(await stopped).toEqual([0, null]);
  } finally {
    client.destroy();
  }
});
