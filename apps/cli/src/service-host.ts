import { spawn } from "node:child_process";
import { tryCatch } from "@patchbay/utils";
import { supportedServiceRuntime } from "./service-runtime.js";

// Exit75 asks the stable launchd shell to restart an unexpected failure. Before
// the real child reports readiness, normal startup rejection exits0. The shell
// separately handles missing Node/adapter paths without a startup restart loop.
async function run() {
  if (!supportedServiceRuntime(process.versions.node)) {
    throw new Error("Unsupported service runtime");
  }

  const [entry, ...args] = process.argv.slice(2);
  if (!entry) {
    return;
  }

  const child = spawn(process.execPath, [entry, ...args], {
    stdio: ["ignore", "inherit", "inherit", "ipc"],
  });

  let stopping = false;
  let ready = false;
  child.on("message", (message: unknown) => {
    if (
      typeof message === "object" &&
      message !== null &&
      "type" in message &&
      message.type === "patchbay.ready"
    ) {
      ready = true;
    }
  });

  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      stopping = true;
      child.kill(signal);
    });
  }

  const exit = await new Promise<{
    code: number | null;
    signal: NodeJS.Signals | null;
  }>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code, signal) => {
      resolve({ code, signal });
    });
  });

  process.exitCode = !stopping && (ready || exit.signal !== null) ? 75 : 0;
}

const [error] = await tryCatch(run);
if (error) {
  process.stderr.write(
    '{"error":{"code":"SERVICE_HOST_FAILED","message":"The foreground server could not start. Restore the complete release and supported runtime, then run service start."}}\n',
  );
  process.exitCode = 0;
}
