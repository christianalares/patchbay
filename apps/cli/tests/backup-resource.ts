import { access, readFile, unlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { createInstallation } from "./installation.js";
import { expect, installationCliPath } from "./installation.js";

// Follow the selected runtime, including PATCHBAY_TEST_CLI extracted releases.
// Server and CLI deployments may contain different native module instances.
export function backupDriverEntry() {
  const serverEntry = join(
    installationCliPath,
    "../../../server/dist/runtime/start.js",
  );
  const services = createRequire(serverEntry).resolve("@patchbay/services");
  return createRequire(services).resolve("better-sqlite3");
}

// Resource-boundary fault fixture. The built app uses the installed driver's
// real incremental backup; this preload holds its public progress callback at
// zero pages. No application state or mutation endpoint is added.
export async function heldSnapshot(
  installation: Awaited<ReturnType<typeof createInstallation>>,
) {
  const hold = join(installation.directory, "hold-sqlite-transfer");
  const entered = join(installation.directory, "sqlite-transfer-entered");
  const preload = join(installation.directory, "sqlite-resource.mjs");
  const driver = backupDriverEntry();
  await writeFile(hold, "hold");
  await writeFile(
    preload,
    `import { createRequire } from "node:module";
import { existsSync, writeFileSync } from "node:fs";
const Database = createRequire(import.meta.url)(${JSON.stringify(driver)});
const backup = Database.prototype.backup;
Database.prototype.backup = function(destination, options = {}) {
  return backup.call(this, destination, { ...options, progress(info) {
    const rate = options.progress?.(info);
    if (!existsSync(${JSON.stringify(entered)})) writeFileSync(${JSON.stringify(entered)}, "entered");
    return existsSync(${JSON.stringify(hold)}) ? 0 : rate;
  } });
};`,
  );
  return {
    environment: {
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${preload}`,
    },
    async entered() {
      await expect
        .poll(async () => {
          return access(entered).then(
            () => true,
            () => false,
          );
        })
        .toBe(true);
    },
    async release() {
      await unlink(hold).catch(() => {});
    },
    async privateStage() {
      const { readdir, stat } = await import("node:fs/promises");
      const directoryEntries = await readdir(installation.dataDir);
      const stages = directoryEntries.filter((name) =>
        name.startsWith(".backup-"),
      );
      expect(stages).toHaveLength(1);
      const stage = join(installation.dataDir, stages[0] ?? "");
      const stageInfo = await stat(stage);
      expect(stageInfo.mode & 0o777).toBe(0o700);
      const fileInfo = await stat(join(stage, "snapshot.sqlite"));
      expect(fileInfo.mode & 0o777).toBe(0o600);
      return stage;
    },
    async leftovers() {
      const { readdir } = await import("node:fs/promises");
      const directoryEntries = await readdir(installation.dataDir);
      return directoryEntries.filter((name) => name.startsWith(".backup-"));
    },
    async source() {
      return readFile(preload, "utf8");
    },
  };
}
