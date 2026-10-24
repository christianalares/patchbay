import { spawn } from "node:child_process";
import { once } from "node:events";
import { tryCatch } from "@patchbay/utils";

// launchd restarts this adapter after a signal/crash. Ordinary foreground startup
// errors exit successfully here so a missing runtime, busy port or unsafe data
// cannot become a persistent restart loop. The CLI still requires HTTP readiness.
async function run() {
  const [entry, ...args] = process.argv.slice(2);
  if (!entry) {
    return;
  }
  const child = spawn(process.execPath, [entry, ...args], {
    stdio: ["ignore", "inherit", "inherit"],
  });
  let stopping = false;
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      stopping = true;
      child.kill(signal);
    });
  }
  const [, signal] = await once(child, "exit");
  process.exitCode = !stopping && signal ? 1 : 0;
}

const [error] = await tryCatch(run);
if (error) {
  process.stderr.write(
    '{"error":{"code":"SERVICE_HOST_FAILED","message":"The foreground server could not start. Restore the complete release and supported runtime, then run service start."}}\n',
  );
  process.exitCode = 0;
}
