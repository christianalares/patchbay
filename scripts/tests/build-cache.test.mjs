import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execute = promisify(execFile);
const repository = fileURLToPath(new URL("../../", import.meta.url));

test("a fresh frozen install runs the Owner journey after every build restores from cache", {
  timeout: 180_000,
}, async (context) => {
  const checkout = await mkdtemp(join(tmpdir(), "patchbay-build-cache-"));
  const cache = join(checkout, ".turbo", "cache");
  const env = { ...process.env, CI: "1" };
  for (const name of Object.keys(env)) {
    if (
      name.startsWith("TURBO_") ||
      name.startsWith("PATCHBAY_") ||
      name === "FORCE_COLOR"
    ) {
      delete env[name];
    }
  }

  async function run(command, args) {
    const result = await execute(command, args, {
      cwd: checkout,
      env,
      maxBuffer: 2_000_000,
      timeout: 120_000,
    });
    return result.stdout;
  }

  async function build(expectedStatus) {
    const summaries = join(checkout, ".turbo", "runs");
    await rm(summaries, { recursive: true, force: true });
    await run("pnpm", [
      "build",
      "--cache=local:rw",
      "--cache-dir",
      cache,
      "--summarize",
    ]);
    const names = await readdir(summaries);
    assert.equal(names.length, 1, "one public Turbo run summary was generated");
    const contents = await readFile(join(summaries, names[0]), "utf8");
    const summary = JSON.parse(contents);
    assert.ok(
      summary !== null &&
        typeof summary === "object" &&
        Array.isArray(summary.tasks),
    );
    assert.ok(summary.tasks.length > 0);
    for (const task of summary.tasks) {
      assert.ok(
        task !== null &&
          typeof task === "object" &&
          task.cache !== null &&
          typeof task.cache === "object",
      );
      assert.equal(
        task.cache.status,
        expectedStatus,
        `${task.taskId}: expected ${expectedStatus}`,
      );
    }
    context.diagnostic(
      `${summary.tasks.length} build tasks reported ${expectedStatus}`,
    );
  }

  async function ownerJourney() {
    await run("pnpm", [
      "--filter",
      "@patchbay/cli",
      "test",
      "owner.spec.ts",
      "--grep",
      "local Owner setup persists and normal login protects management until logout",
    ]);
  }

  try {
    const listed = await execute(
      "git",
      ["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
      { cwd: repository },
    );
    const removed = await execute("git", ["ls-files", "--deleted", "-z"], {
      cwd: repository,
    });
    const deleted = new Set(removed.stdout.split("\0").filter(Boolean));
    for (const name of listed.stdout.split("\0").filter(Boolean)) {
      if (deleted.has(name)) {
        continue;
      }
      const destination = join(checkout, name);
      await mkdir(dirname(destination), { recursive: true });
      await copyFile(join(repository, name), destination);
    }
    await run("git", ["init", "--quiet"]);
    await run("git", ["add", "."]);
    await run("pnpm", ["install", "--frozen-lockfile"]);
    await build("MISS");
    await ownerJourney();
    context.diagnostic("cold-build public Owner journey passed");

    await rm(join(checkout, "node_modules"), { recursive: true, force: true });
    for (const parent of ["apps", "packages"]) {
      const packages = await readdir(join(checkout, parent), {
        withFileTypes: true,
      });
      for (const entry of packages) {
        if (entry.isDirectory()) {
          await rm(join(checkout, parent, entry.name, "node_modules"), {
            recursive: true,
            force: true,
          });
          await rm(join(checkout, parent, entry.name, "dist"), {
            recursive: true,
            force: true,
          });
        }
      }
    }
    await run("pnpm", ["install", "--frozen-lockfile"]);
    await build("HIT");
    await ownerJourney();
    context.diagnostic(
      "fresh-install cached-build public Owner journey passed",
    );
  } finally {
    await rm(checkout, { recursive: true, force: true });
  }
});
