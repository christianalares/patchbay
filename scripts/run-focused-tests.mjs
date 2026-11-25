import { spawnSync } from "node:child_process";

const selection = process.argv.slice(2);
if (!selection.some((argument) => argument.endsWith(".spec.ts"))) {
  process.stderr.write(
    "Select at least one .spec.ts file: pnpm test:focused catalog.spec.ts [--grep 'scenario']. Use pnpm test:full for the complete suite.\n",
  );
  process.exit(2);
}

for (const args of [
  ["build"],
  ["--filter", "@patchbay/cli", "test", ...selection],
]) {
  const result = spawnSync("pnpm", args, { stdio: "inherit" });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}
