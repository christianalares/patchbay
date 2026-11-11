import { execFileSync } from "node:child_process";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { arch, platform } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const packageText = await readFile(
  new URL("../apps/cli/package.json", import.meta.url),
  "utf8",
);
const { version } = JSON.parse(packageText);
const destination = resolve(
  root,
  "release",
  `patchbay-${version}-${platform()}-${arch()}`,
);
await mkdir(resolve(root, "release"), { recursive: true });
const staging = await mkdtemp(resolve(root, "release", ".assembly-"));

try {
  for (const app of ["server", "cli"]) {
    execFileSync(
      "pnpm",
      [
        "--filter",
        `@patchbay/${app}`,
        "deploy",
        "--prod",
        resolve(staging, "apps", app),
      ],
      { cwd: root, stdio: "inherit" },
    );
  }

  await mkdir(resolve(staging, "bin"), { recursive: true });
  const launcher = resolve(staging, "bin", "patchbay");
  await writeFile(
    launcher,
    '#!/bin/sh\nexec node "$(dirname "$0")/../apps/cli/dist/main.js" "$@"\n',
  );
  await chmod(launcher, 0o755);
  await writeFile(
    resolve(staging, "README.txt"),
    `Patchbay ${version}\nRequires Node.js 24.15–24.x on ${platform()} ${arch()}.\nRun bin/patchbay --help. Keep the complete release directory together.\nNative dependencies belong to this platform/Node ABI.\nInstallation data is stored separately; do not put it in this release directory.\n`,
  );
  await rm(destination, { recursive: true, force: true });
  await rename(staging, destination);
  execFileSync(
    "tar",
    [
      "-czf",
      `${destination}.tar.gz`,
      "-C",
      resolve(root, "release"),
      `patchbay-${version}-${platform()}-${arch()}`,
    ],
    { stdio: "inherit" },
  );
  process.stdout.write(`Assembled ${destination}\n`);
} finally {
  await rm(staging, { recursive: true, force: true });
}
