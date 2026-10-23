import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test as base, expect } from "@playwright/test";

const cli =
  process.env.PATCHBAY_TEST_CLI ??
  fileURLToPath(new URL("../dist/main.js", import.meta.url));

export const test = base.extend<{
  installation: Awaited<ReturnType<typeof createInstallation>>;
}>({
  // Playwright requires an object pattern to declare fixture dependencies.
  // biome-ignore lint/correctness/noEmptyPattern: this fixture has no dependencies
  installation: async ({}, use) => {
    const installation = await createInstallation();

    try {
      await use(installation);
    } finally {
      await installation.dispose();
    }
  },
});

async function createInstallation() {
  const directory = await mkdtemp(join(tmpdir(), "patchbay-test-"));
  const dataDir = join(directory, "state");
  const socket = createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const address = socket.address();

  if (!address || typeof address === "string") {
    throw new Error("Expected a TCP address");
  }

  const port = address.port;
  socket.close();
  await once(socket, "close");
  const url = `http://127.0.0.1:${port}`;
  const processes: ChildProcess[] = [];

  function launch(args: string[]) {
    const env = { ...process.env };
    delete env.FORCE_COLOR;
    delete env.NO_COLOR;

    for (const name of Object.keys(env)) {
      if (name.startsWith("PATCHBAY_")) {
        delete env[name];
      }
    }

    const child = spawn(process.execPath, [cli, ...args], {
      cwd: directory,
      env,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    processes.push(child);
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (data) => {
      stdout += data;
    });
    child.stderr.on("data", (data) => {
      stderr += data;
    });
    const exited = once(child, "close");

    return {
      child,
      async result() {
        const timeout = setTimeout(() => {
          child.kill("SIGTERM");
        }, 5_000);

        try {
          const [code, signal] = await exited;
          return { code, signal, stdout, stderr };
        } finally {
          clearTimeout(timeout);
        }
      },
      async stop(signal: NodeJS.Signals = "SIGTERM") {
        if (child.exitCode === null && child.signalCode === null) {
          if (signal === "SIGKILL" && child.pid) {
            process.kill(-child.pid, signal);
          } else {
            child.kill(signal);
          }
        }

        return exited;
      },
      async ready() {
        await expect
          .poll(async () => {
            if (child.exitCode !== null) {
              throw new Error(`Server exited: ${stderr}`);
            }

            try {
              const response = await fetch(`${url}/health/ready`);
              return response.status;
            } catch {
              return 0;
            }
          })
          .toBe(200);
      },
    };
  }

  return {
    directory,
    dataDir,
    port,
    url,
    launch,
    serve(extra: string[] = []) {
      return launch([
        "serve",
        "--data-dir",
        dataDir,
        "--port",
        String(port),
        ...extra,
      ]);
    },
    async status() {
      const response = await fetch(`${url}/api/installation/status`);
      expect(response.status).toBe(200);
      return response.json();
    },
    async dispose() {
      for (const child of processes) {
        if (child.exitCode === null && child.signalCode === null) {
          const exited = once(child, "close");
          child.kill("SIGTERM");
          await exited;
        }
      }

      await rm(directory, { recursive: true, force: true });
    },
  };
}

export { expect };
