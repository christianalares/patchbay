import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import {
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const evidence = resolve(
  process.argv[2] ?? "/tmp/patchbay-native-release-evidence",
);
await mkdir(evidence, { recursive: true, mode: 0o700 });

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    timeout: 180_000,
    maxBuffer: 32 * 1024 * 1024,
    ...options,
  });

  if (result.error || result.status !== 0) {
    throw new Error(
      `${command} failed: ${result.error?.message ?? result.stderr}`,
    );
  }

  return result.stdout;
}

async function hashFile(path) {
  const hash = createHash("sha256");

  for await (const chunk of createReadStream(path)) {
    hash.update(chunk);
  }

  return hash.digest("hex");
}

async function sourceHashes() {
  const paths = run("git", ["ls-files", "-z"]).split("\0").filter(Boolean);
  const hashes = {};

  for (const path of paths) {
    const fullPath = join(root, path);
    const info = await lstat(fullPath);
    const contents = info.isSymbolicLink()
      ? await readlink(fullPath)
      : await readFile(fullPath);
    hashes[path] = createHash("sha256").update(contents).digest("hex");
  }

  return hashes;
}

async function verifyLinks(directory, releaseRoot) {
  const entries = await readdir(directory, { withFileTypes: true });
  let count = 0;

  for (const entry of entries) {
    const path = join(directory, entry.name);

    if (entry.isSymbolicLink()) {
      const target = await realpath(path);
      const relation = relative(releaseRoot, target);

      if (
        relation === ".." ||
        relation.startsWith("../") ||
        relation.startsWith("/")
      ) {
        throw new Error(
          "Release dependency link escapes the extracted release",
        );
      }

      count += 1;
    } else if (entry.isDirectory()) {
      const nestedCount = await verifyLinks(path, releaseRoot);
      count += nestedCount;
    }
  }

  return count;
}

const pinnedNodeText = await readFile(join(root, ".node-version"), "utf8");
const pinnedNode = pinnedNodeText.trim();

if (
  process.platform !== "darwin" ||
  process.arch !== "x64" ||
  process.version !== `v${pinnedNode}`
) {
  throw new Error(
    "This release check requires the pinned Node on a native macOS x64 host",
  );
}

if (run("uname", ["-m"]).trim() !== "x86_64") {
  throw new Error("The selected runner is not native Intel macOS");
}

const cpu = run("/usr/sbin/sysctl", ["-n", "machdep.cpu.brand_string"]).trim();

if (!cpu.includes("Intel")) {
  throw new Error(
    "Expected an Intel hardware CPU rather than translated x64 execution",
  );
}

const head = run("git", ["rev-parse", "HEAD"]).trim();
const before = await sourceHashes();
const packageText = await readFile(join(root, "apps/cli/package.json"), "utf8");
const { version } = JSON.parse(packageText);
const releaseName = `patchbay-${version}-darwin-x64`;
const archive = join(root, "release", `${releaseName}.tar.gz`);
const archiveHash = await hashFile(archive);
const archiveInfo = await lstat(archive);
await copyFile(archive, join(evidence, `${releaseName}.tar.gz`));
const members = run("tar", ["-tzf", archive]).trim().split("\n");

if (
  members.some((name) => {
    return (
      !name.startsWith(`${releaseName}/`) || name.split("/").includes("..")
    );
  })
) {
  throw new Error("Unexpected release archive member");
}

const temporaryPath = await mkdtemp(join(tmpdir(), "patchbay-native-release-"));
const temporary = await realpath(temporaryPath);
const receipt = {
  head,
  platform: process.platform,
  arch: process.arch,
  cpu,
  osVersion: run("/usr/bin/sw_vers", ["-productVersion"]).trim(),
  osBuild: run("/usr/bin/sw_vers", ["-buildVersion"]).trim(),
  node: process.version,
  archive: `${releaseName}.tar.gz`,
  archiveBytes: archiveInfo.size,
  archiveSha256: archiveHash,
  source: before,
};

try {
  run("tar", ["-xzf", archive, "-C", temporary]);
  const releaseRoot = join(temporary, releaseName);
  receipt.containedDependencyLinks = await verifyLinks(
    releaseRoot,
    releaseRoot,
  );
  const environment = { ...process.env };

  for (const name of Object.keys(environment)) {
    if (
      name.startsWith("PATCHBAY_") ||
      name === "NODE_OPTIONS" ||
      name === "NODE_PATH"
    ) {
      delete environment[name];
    }
  }

  const launcher = join(releaseRoot, "bin/patchbay");
  const help = run(launcher, ["--help"], {
    cwd: temporary,
    env: { ...environment, PATH: `${dirname(process.execPath)}:/usr/bin:/bin` },
  });
  await writeFile(join(evidence, "launcher-help.log"), help, { mode: 0o600 });
  receipt.actualSparsePathLauncherHelp = true;
  const probe = `import { createRequire } from 'node:module'; import { realpathSync } from 'node:fs'; const require = createRequire(realpathSync(${JSON.stringify(join(releaseRoot, "apps/server/node_modules/@patchbay/services/package.json"))})); const Database = require('better-sqlite3'); const database = new Database(':memory:'); const sqlite = database.prepare('select sqlite_version() as version').get().version; const addons = process.report.getReport().sharedObjects.filter((path) => path.endsWith('.node')); database.close(); console.log(JSON.stringify({ platform: process.platform, arch: process.arch, node: process.version, abi: process.versions.modules, napi: process.versions.napi, sqlite, addons }));`;
  const native = JSON.parse(
    run(process.execPath, ["--input-type=module", "-e", probe], {
      cwd: temporary,
      env: environment,
    }),
  );

  if (
    native.platform !== "darwin" ||
    native.arch !== "x64" ||
    !native.addons.some((path) => {
      return path.startsWith(releaseRoot) && path.endsWith("darwin-x64.node");
    })
  ) {
    throw new Error(
      "Extracted release did not load its native macOS x64 SQLite addon",
    );
  }

  receipt.native = native;

  const testCommandTimeoutMs = 15_000;
  const publicTestTimeoutMs = 60_000;
  const args = [
    "--filter",
    "@patchbay/cli",
    "exec",
    "playwright",
    "test",
    "tests/installation.spec.ts",
    "tests/owner.spec.ts",
    "--timeout",
    String(publicTestTimeoutMs),
    "--grep",
    "the dashboard and CLI inspect the same ready installation requiring setup|a restart reuses the durable installation instead of creating another|local Owner setup persists and normal login protects management until logout",
  ];
  const journey = spawnSync("pnpm", args, {
    cwd: root,
    env: {
      ...environment,
      PATCHBAY_TEST_CLI: join(releaseRoot, "apps/cli/dist/main.js"),
      PATCHBAY_TEST_COMMAND_TIMEOUT_MS: String(testCommandTimeoutMs),
    },
    encoding: "utf8",
    timeout: 180_000,
    maxBuffer: 32 * 1024 * 1024,
  });
  await writeFile(
    join(evidence, "public-journeys.log"),
    `${journey.stdout ?? ""}${journey.stderr ?? ""}`,
    { mode: 0o600 },
  );
  receipt.publicJourneys = {
    command: ["pnpm", ...args],
    actualEntrypoint: "extracted CLI JavaScript through pinned Node",
    testCommandTimeoutMs,
    publicTestTimeoutMs,
    exit: journey.status,
    error: journey.error?.message ?? null,
  };

  if (
    journey.error ||
    journey.status !== 0 ||
    !/\b3 passed\b/.test(journey.stdout)
  ) {
    throw new Error(
      "Selected extracted-release public journeys failed; inspect retained log",
    );
  }

  const after = await sourceHashes();
  receipt.sourceUnchanged = JSON.stringify(before) === JSON.stringify(after);
  receipt.endHead = run("git", ["rev-parse", "HEAD"]).trim();
  receipt.endStatus = run("git", ["status", "--porcelain"]);

  if (
    !receipt.sourceUnchanged ||
    receipt.endHead !== head ||
    receipt.endStatus !== ""
  ) {
    throw new Error("Tracked source changed during the native release check");
  }

  receipt.complete = true;
} finally {
  await writeFile(
    join(evidence, "receipt.json"),
    `${JSON.stringify(receipt, null, 2)}\n`,
    { mode: 0o600 },
  );
  await rm(temporary, { recursive: true, force: true });
}

process.stdout.write(
  `Verified native macOS x64 release ${head}: sparse-PATH launcher, target SQLite and 3 extracted-CLI public journeys\n`,
);
