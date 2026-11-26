import { randomUUID } from "node:crypto";
import {
  access,
  chmod,
  link,
  mkdir,
  readdir,
  readFile,
  symlink,
  truncate,
  unlink,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "./installation.js";
import { browserHeaders, identifier } from "./management.js";
import { damageSnapshot, transformArtifact } from "./restore-artifact.js";
import {
  restoreBackupSecret,
  restoreFixture,
  restoreOwnerPassword,
} from "./restore-fixture.js";

test("restore rejects malformed framing and authenticated hostile contents without publication", async ({
  installation,
}) => {
  test.setTimeout(120_000);
  const fixture = await restoreFixture(installation, async (headers) => {
    const response = await fetch(
      `${installation.url}/api/management/v1/connections`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          name: "Retained Notes",
          providerName: "Notes",
          endpoint: "https://notes.example/mcp",
          network: "public",
          allowPlaintextCredentials: false,
          protocolVersion: "2026-07-28",
          credential: { type: "none" },
        }),
      },
    );
    expect(response.status).toBe(200);
  });
  const bytes = await readFile(fixture.archive);
  const cases: [string, Buffer, string][] = [];
  const magic = Buffer.from(bytes);
  magic[0] = 0;
  const suite = Buffer.from(bytes);
  suite.writeUInt16BE(2, 10);
  const version = Buffer.from(bytes);
  version.writeUInt16BE(2, 8);
  const tag = Buffer.from(bytes);
  tag[tag.length - 1] = (tag[tag.length - 1] ?? 0) ^ 1;
  const header = Buffer.from(bytes);
  header[13] = (header[13] ?? 0) ^ 1;
  cases.push(
    ["magic", magic, "BACKUP_INVALID"],
    ["suite", suite, "BACKUP_UNSUPPORTED"],
    ["version", version, "BACKUP_UNSUPPORTED"],
    ["tag", tag, "BACKUP_INVALID"],
    ["header", header, "BACKUP_INVALID"],
    ["truncated", bytes.subarray(0, -1), "BACKUP_INVALID"],
    [
      "trailing",
      Buffer.concat([bytes, Buffer.from("extra")]),
      "BACKUP_INVALID",
    ],
  );
  for (const [name, content, code] of cases) {
    const input = join(installation.directory, `${name}.pby`);
    await writeFile(input, content, { mode: 0o600 });
    const destination = join(installation.directory, `rejected-${name}`);
    const result = await fixture.restore(destination, input).result();
    expect(result.code, name).toBe(1);
    expect(JSON.parse(result.stderr).error.code, name).toBe(code);
    await expect(access(destination)).rejects.toThrow();
  }
  const wrong = await fixture
    .restore(
      join(installation.directory, "wrong-secret"),
      fixture.archive,
      "wrong backup secret of enough length",
    )
    .result();
  expect(JSON.parse(wrong.stderr).error.code).toBe("BACKUP_INVALID");
  for (const [name, change, code] of [
    [
      "unknown-field",
      (value) => {
        value.manifest.path = "../../escape";
      },
      "BACKUP_INVALID",
    ],
    [
      "identity",
      (value) => {
        value.manifest.installationId = randomUUID();
      },
      "BACKUP_INVALID",
    ],
    [
      "newer-history",
      (value) => {
        (value.manifest.migrations as unknown[]).push({
          id: Number.MAX_SAFE_INTEGER,
          checksum: "0".repeat(64),
        });
      },
      "BACKUP_INCOMPATIBLE",
    ],
    [
      "duplicate-json",
      (value) => {
        value.manifestBytes = Buffer.from(
          JSON.stringify(value.manifest).replace(
            '"version":1',
            '"version":1,"version":1',
          ),
        );
      },
      "BACKUP_INVALID",
    ],
    [
      "marker",
      (value) => {
        const marker = JSON.parse(value.components[1]?.toString() ?? "");
        marker.verifier = "0".repeat(64);
        value.components[1] = Buffer.from(JSON.stringify(marker));
      },
      "BACKUP_INVALID",
    ],
    [
      "view",
      async (value) => {
        await damageSnapshot(
          value.components,
          join(installation.directory, "hostile-view.sqlite"),
          "CREATE VIEW hostile_view AS SELECT load_extension('untrusted')",
        );
      },
      "BACKUP_INCOMPATIBLE",
    ],
    [
      "trigger",
      async (value) => {
        await damageSnapshot(
          value.components,
          join(installation.directory, "hostile-trigger.sqlite"),
          "CREATE TRIGGER hostile_trigger AFTER UPDATE ON installation BEGIN DELETE FROM owner; END",
        );
      },
      "BACKUP_INCOMPATIBLE",
    ],
    [
      "altered-table",
      async (value) => {
        await damageSnapshot(
          value.components,
          join(installation.directory, "hostile-table.sqlite"),
          "ALTER TABLE installation ADD hostile text",
        );
      },
      "BACKUP_INCOMPATIBLE",
    ],
    [
      "inconsistent-shortcut-name",
      async (value) => {
        await damageSnapshot(
          value.components,
          join(installation.directory, "inconsistent-shortcut-name.sqlite"),
          "UPDATE connection SET shortcut_name = 'pbc-another-connection'",
        );
      },
      "BACKUP_INVALID",
    ],
  ] satisfies [string, Parameters<typeof transformArtifact>[3], string][]) {
    const input = join(installation.directory, `${name}.pby`);
    await transformArtifact(
      fixture.archive,
      input,
      restoreBackupSecret,
      change,
    );
    const destination = join(installation.directory, `rejected-${name}`);
    const result = await fixture.restore(destination, input).result();
    expect(result.code, name).toBe(1);
    expect(JSON.parse(result.stderr).error.code, name).toBe(code);
    await expect(access(destination)).rejects.toThrow();
  }
  const stagingEntries = await readdir(installation.directory);
  expect(
    stagingEntries.filter((name) => {
      return name.startsWith(".patchbay-restore-");
    }),
  ).toEqual([]);
});

for (const order of ["server-first", "restore-first"] as const) {
  test(`restore publication retains one lock inode with ${order}`, async ({
    installation,
  }) => {
    const fixture = await restoreFixture(installation);
    const destination = join(installation.directory, "raced-copy");
    const hold = join(installation.directory, "hold-rename");
    const entered = join(installation.directory, "rename-entered");
    const preload = join(installation.directory, "rename-gate.mjs");
    await writeFile(hold, "hold");
    await writeFile(
      preload,
      `import fs from "node:fs"; import { basename } from "node:path"; import { setTimeout } from "node:timers/promises"; import { syncBuiltinESMExports } from "node:module";
const rename = fs.promises.rename;
fs.promises.rename = async (from, to) => {
  if (basename(String(from)).startsWith(".patchbay-restore-")) {
    ${order === "restore-first" ? "await rename(from, to);" : ""}
    fs.writeFileSync(${JSON.stringify(entered)}, "entered");
    while (fs.existsSync(${JSON.stringify(hold)})) await setTimeout(5);
    ${order === "server-first" ? "return rename(from, to);" : "return;"}
  }
  return rename(from, to);
}; syncBuiltinESMExports();`,
    );
    const command = fixture.restore(
      destination,
      fixture.archive,
      restoreBackupSecret,
      { NODE_OPTIONS: `--import ${preload}` },
    );
    await expect
      .poll(() => {
        return access(entered).then(
          () => true,
          () => false,
        );
      })
      .toBe(true);
    const server = installation.launch([
      "serve",
      "--data-dir",
      destination,
      "--port",
      String(installation.port),
      "--origin",
      installation.url,
    ]);
    if (order === "server-first") {
      await server.ready();
      const before = await installation.status();
      expect(before.installationId).not.toBe(fixture.identity.installationId);
      await unlink(hold);
      const refused = await command.result();
      expect(JSON.parse(refused.stderr).error.code).toBe(
        "RESTORE_DESTINATION_EXISTS",
      );
      const preservedStatus = await installation.status();
      expect(preservedStatus).toEqual(before);
      await server.stop();
    } else {
      const refused = await server.result();
      expect(JSON.parse(refused.stderr).error.code).toBe("INSTALLATION_BUSY");
      await unlink(hold);
      const restored = await command.result();
      expect(restored.code, restored.stderr).toBe(0);
      const resumed = installation.launch([
        "serve",
        "--data-dir",
        destination,
        "--port",
        String(installation.port),
        "--origin",
        installation.url,
      ]);
      await resumed.ready();
      const restoredStatus = await installation.status();
      expect(restoredStatus.installationId).toBe(
        fixture.identity.installationId,
      );
      await resumed.stop();
    }
  });
}

test("failed parent fsync preserves possibly published complete state and refuses retry", async ({
  installation,
}) => {
  const fixture = await restoreFixture(installation);
  const destination = join(installation.directory, "uncertain-copy");
  const preload = join(installation.directory, "parent-sync-fault.mjs");
  await writeFile(
    preload,
    `import fs from "node:fs"; import { syncBuiltinESMExports } from "node:module"; const open = fs.promises.open;
fs.promises.open = async (path, ...args) => { const handle = await open(path, ...args); if (String(path) === ${JSON.stringify(installation.directory)}) { const sync = handle.sync.bind(handle); handle.sync = async () => { await sync(); throw Object.assign(new Error("parent fsync fault"), { code: "EIO" }); }; } return handle; }; syncBuiltinESMExports();`,
  );
  const failed = await fixture
    .restore(destination, fixture.archive, restoreBackupSecret, {
      NODE_OPTIONS: `--import ${preload}`,
    })
    .result();
  expect(JSON.parse(failed.stderr).error.code).toBe(
    "RESTORE_PUBLICATION_UNCONFIRMED",
  );
  const retry = await fixture.restore(destination).result();
  expect(JSON.parse(retry.stderr).error.code).toBe(
    "RESTORE_DESTINATION_EXISTS",
  );
  const server = installation.launch([
    "serve",
    "--data-dir",
    destination,
    "--port",
    String(installation.port),
    "--origin",
    installation.url,
  ]);
  await server.ready();
  const publishedStatus = await installation.status();
  expect(publishedStatus.installationId).toBe(fixture.identity.installationId);
  const login = await fetch(`${installation.url}/api/auth/sign-in/email`, {
    method: "POST",
    headers: browserHeaders(installation.url),
    body: JSON.stringify({ email: identifier, password: restoreOwnerPassword }),
  });
  expect(login.status).toBe(200);
  await server.stop();
});

test("restore cancels a held real KDF within shutdown grace and unsupported suites never derive", async ({
  installation,
}) => {
  const fixture = await restoreFixture(installation);
  const entered = join(installation.directory, "scrypt-entered");
  const preload = join(installation.directory, "held-scrypt.mjs");
  await writeFile(
    preload,
    `import crypto from "node:crypto"; import { writeFileSync } from "node:fs"; import { syncBuiltinESMExports } from "node:module";
const scrypt = crypto.scrypt; crypto.scrypt = (...args) => { if (process.send && args[3]?.N === 131072) { writeFileSync(${JSON.stringify(entered)}, String(process.pid)); const callback = args.pop(); return scrypt(...args, () => { setInterval(() => {}, 1000); }); } return scrypt(...args); }; syncBuiltinESMExports();`,
  );
  const bytes = await readFile(fixture.archive);
  bytes.writeUInt16BE(2, 10);
  const unsupported = join(installation.directory, "unsupported.pby");
  await writeFile(unsupported, bytes, { mode: 0o600 });
  const environment = { NODE_OPTIONS: `--import ${preload}` };
  const refused = await fixture
    .restore(
      join(installation.directory, "unsupported-copy"),
      unsupported,
      restoreBackupSecret,
      environment,
    )
    .result();
  expect(JSON.parse(refused.stderr).error.code).toBe("BACKUP_UNSUPPORTED");
  await expect(access(entered)).rejects.toThrow();
  const destination = join(installation.directory, "cancelled-copy");
  const command = fixture.restore(
    destination,
    fixture.archive,
    restoreBackupSecret,
    environment,
  );
  await expect
    .poll(() => {
      return access(entered).then(
        () => true,
        () => false,
      );
    })
    .toBe(true);
  const began = performance.now();
  command.child.kill("SIGTERM");
  const cancelled = await command.result();
  expect(cancelled.code).toBe(1);
  expect(performance.now() - began).toBeLessThan(5000);
  await expect(access(destination)).rejects.toThrow();
  const remainingEntries = await readdir(installation.directory);
  expect(
    remainingEntries.filter((name) => {
      return name.startsWith(".patchbay-restore-");
    }),
  ).toEqual([]);
});

test("restore custody rejects existing destinations unsafe inputs and reused Owner passwords", async ({
  installation,
}) => {
  const fixture = await restoreFixture(installation);
  const empty = join(installation.directory, "empty");
  await mkdir(empty, { mode: 0o700 });
  for (const destination of [empty, installation.dataDir]) {
    const result = await fixture.restore(destination).result();
    expect(JSON.parse(result.stderr).error.code).toBe(
      "RESTORE_DESTINATION_EXISTS",
    );
  }
  const symlinked = join(installation.directory, "linked.pby");
  await symlink(fixture.archive, symlinked);
  const unsafe = await fixture
    .restore(join(installation.directory, "symlink-copy"), symlinked)
    .result();
  expect(unsafe.code).toBe(1);
  const hardlinked = join(installation.directory, "hard.pby");
  await link(fixture.archive, hardlinked);
  const hard = await fixture
    .restore(join(installation.directory, "hard-copy"), hardlinked)
    .result();
  expect(JSON.parse(hard.stderr).error.code).toBe("INPUT_UNSAFE");
  const { unlink } = await import("node:fs/promises");
  await unlink(hardlinked);
  const { password } = await import("./management.js");
  await writeFile(fixture.passwordFile, password);
  const reused = await fixture
    .restore(join(installation.directory, "reused-password"))
    .result();
  expect(JSON.parse(reused.stderr).error.code).toBe("RESTORE_PASSWORD_REUSED");
  await writeFile(fixture.passwordFile, restoreOwnerPassword);
  const oversized = join(installation.directory, "oversize.pby");
  await writeFile(oversized, "", { mode: 0o600 });
  await truncate(oversized, 1024 ** 3 + 128 * 1024 + 1);
  const large = await fixture
    .restore(join(installation.directory, "oversize-copy"), oversized)
    .result();
  expect(JSON.parse(large.stderr).error.code).toBe("BACKUP_INVALID");
  await chmod(fixture.archive, 0o644);
  const permissions = await fixture
    .restore(join(installation.directory, "permissions-copy"))
    .result();
  expect(JSON.parse(permissions.stderr).error.code).toBe("INPUT_UNSAFE");
});

test("restore reports private staging cleanup failure without destination success", async ({
  installation,
}) => {
  const fixture = await restoreFixture(installation);
  const corrupted = await readFile(fixture.archive);
  corrupted[corrupted.length - 1] = (corrupted[corrupted.length - 1] ?? 0) ^ 1;
  const input = join(installation.directory, "invalid-tag.pby");
  await writeFile(input, corrupted, { mode: 0o600 });
  const preload = join(installation.directory, "cleanup-fault.mjs");
  await writeFile(
    preload,
    `import fs from "node:fs"; import { syncBuiltinESMExports } from "node:module"; const rm = fs.promises.rm; fs.promises.rm = async (path, options) => { if (String(path).includes("/.patchbay-restore-")) { throw Object.assign(new Error("injected private cleanup failure"), { code: "EACCES" }); } return rm(path, options); }; syncBuiltinESMExports();`,
  );
  const destination = join(installation.directory, "cleanup-copy");
  const result = await fixture
    .restore(destination, input, restoreBackupSecret, {
      NODE_OPTIONS: `--import ${preload}`,
    })
    .result();
  expect(result.code).toBe(1);
  expect(JSON.parse(result.stderr).error.code).toBe("RESTORE_CLEANUP_REQUIRED");
  expect(result.stdout).toBe("");
  expect(result.stderr).not.toContain(restoreBackupSecret);
  await expect(access(destination)).rejects.toThrow();
  const cleanupEntries = await readdir(installation.directory);
  const remaining = cleanupEntries.filter((name) => {
    return name.startsWith(".patchbay-restore-");
  });
  expect(remaining).toHaveLength(1);
  const { stat } = await import("node:fs/promises");
  const stage = await stat(join(installation.directory, remaining[0] ?? ""));
  expect(stage.mode & 0o777).toBe(0o700);
});

test("the real whole restore deadline terminates a held derivation and cleans private staging", async ({
  installation,
}) => {
  test.setTimeout(200_000);
  const fixture = await restoreFixture(installation);
  const entered = join(installation.directory, "deadline-kdf-entered");
  const preload = join(installation.directory, "deadline-kdf.mjs");
  await writeFile(
    preload,
    `import crypto from "node:crypto"; import { writeFileSync } from "node:fs"; import { syncBuiltinESMExports } from "node:module"; const scrypt = crypto.scrypt; crypto.scrypt = (...args) => { if (process.send && args[3]?.N === 131072) { writeFileSync(${JSON.stringify(entered)}, String(process.pid)); args.pop(); return scrypt(...args, () => { setInterval(() => {}, 1000); }); } return scrypt(...args); }; syncBuiltinESMExports();`,
  );
  const destination = join(installation.directory, "deadline-copy");
  const began = performance.now();
  const command = fixture.restore(
    destination,
    fixture.archive,
    restoreBackupSecret,
    { NODE_OPTIONS: `--import ${preload}` },
  );
  await expect
    .poll(() => command.child.exitCode, { timeout: 190_000, intervals: [500] })
    .toBe(1);
  const result = await command.result();
  expect(performance.now() - began).toBeGreaterThan(179_000);
  expect(performance.now() - began).toBeLessThan(190_000);
  expect(JSON.parse(result.stderr).error.code).toBe("BACKUP_INVALID");
  await expect(access(destination)).rejects.toThrow();
  const deadlineEntries = await readdir(installation.directory);
  expect(
    deadlineEntries.filter((name) => {
      return name.startsWith(".patchbay-restore-");
    }),
  ).toEqual([]);
  const enteredPid = await readFile(entered, "utf8");
  const childPid = Number(enteredPid);
  expect(() => process.kill(childPid, 0)).toThrow();
});

test("unsupported authenticated inner versions and profiles give upgrade guidance before publication", async ({
  installation,
}) => {
  const fixture = await restoreFixture(installation, async (headers) => {
    const created = await fetch(
      `${installation.url}/api/management/v1/connections`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          name: "Recognized adapter",
          providerName: "Controlled",
          endpoint: "https://example.test/mcp",
          network: "public",
          allowPlaintextCredentials: false,
          protocolVersion: "2026-07-28",
          credential: { type: "none" },
        }),
      },
    );
    expect(created.status).toBe(200);
  });
  for (const category of [
    "manifest",
    "publication",
    "adapter",
    "credential",
  ] as const) {
    const input = join(installation.directory, `unsupported-${category}.pby`);
    await transformArtifact(
      fixture.archive,
      input,
      restoreBackupSecret,
      async (value) => {
        if (category === "manifest") {
          value.manifest.version = 2;
        } else if (category === "publication") {
          const publication = JSON.parse(
            value.components[1]?.toString() ?? "null",
          );
          publication.version = 2;
          value.components[1] = Buffer.from(JSON.stringify(publication));
        } else {
          await damageSnapshot(
            value.components,
            join(installation.directory, `${category}.sqlite`),
            category === "adapter"
              ? "UPDATE connection SET adapter = 'future-adapter-v2'"
              : "UPDATE connection SET credential_type = 'future-credential-v2'",
          );
        }
      },
    );
    const destination = join(installation.directory, `unsupported-${category}`);
    const result = await fixture.restore(destination, input).result();
    expect(result.code, category).toBe(1);
    const body = JSON.parse(result.stderr);
    expect(body.error.code, category).toBe("BACKUP_INCOMPATIBLE");
    expect(body.error.message).toContain("release");
    await expect(access(destination)).rejects.toThrow();
  }
});
