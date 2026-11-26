import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { tryCatch } from "@patchbay/utils";
import { z } from "zod";
import {
  botInstallation,
  createBot,
  issueBotToken,
} from "./bot-installation.js";
import { controlledClient } from "./consumer-client.js";
import { consumerInstallation } from "./consumer-installation.js";
import { httpRequest } from "./http.js";
import {
  createInstallation,
  expect,
  installationCliPath,
  test,
} from "./installation.js";

const execute = promisify(execFile);
async function cli(args: string[], entry = installationCliPath) {
  const env = { ...process.env };
  delete env.FORCE_COLOR;
  delete env.NO_COLOR;
  for (const key of Object.keys(env)) {
    if (key.startsWith("PATCHBAY_")) {
      delete env[key];
    }
  }
  const [error, result] = await tryCatch(() => {
    return execute(process.execPath, [entry, "service", ...args, "--json"], {
      timeout: 40_000,
      env,
      cwd: "/",
    });
  });
  if (error) {
    const captured = z
      .object({
        code: z.union([z.number(), z.string()]).nullable(),
        stdout: z.string(),
        stderr: z.string(),
      })
      .parse(error);
    return captured;
  }
  return { code: 0, ...result };
}

async function jobObservation(label: string) {
  const listed = await execute("/bin/launchctl", ["list"]);
  const row = listed.stdout
    .split("\n")
    .map((line) => line.trim().split(/\s+/))
    .find((parts) => parts[2] === label);
  if (!row) {
    return undefined;
  }
  return {
    pid: row[0],
    exitStatus: row[1],
  };
}
async function jobPid(label: string) {
  const observed = await jobObservation(label);
  return observed?.pid && /^\d+$/.test(observed.pid)
    ? Number(observed.pid)
    : undefined;
}
async function processGone(pid: number) {
  const [error] = await tryCatch(() => process.kill(pid, 0));
  if (!error) {
    return false;
  }
  const missing = z.object({ code: z.literal("ESRCH") }).safeParse(error);
  if (!missing.success) {
    throw error;
  }
  return true;
}
async function ownedProcessTree(label: string) {
  const job = await jobPid(label);
  if (!job) {
    throw new Error("Expected a running owned launchd job");
  }
  const observed = await execute("/bin/ps", ["-axo", "pid=,ppid="]);
  const records = observed.stdout
    .trim()
    .split("\n")
    .map((line) => {
      const [pid, parent] = line.trim().split(/\s+/).map(Number);
      return { pid, parent };
    });
  const adapter = records.find((record) => record.parent === job)?.pid;
  const server = records.find((record) => record.parent === adapter)?.pid;
  if (!adapter || !server) {
    throw new Error("Expected guard, adapter and foreground server processes");
  }
  return { job, adapter, server, pids: [job, adapter, server] };
}
async function cleanup(serviceDir: string) {
  const { realpath, rm } = await import("node:fs/promises");
  const parent = await realpath(dirname(serviceDir));
  const canonical = join(parent, basename(serviceDir));
  const label = `io.patchbay.${createHash("sha256").update(canonical).digest("hex").slice(0, 24)}`;
  const pid = await jobPid(label);
  await cli(["uninstall", "--service-dir", serviceDir]);

  // Emergency cleanup belongs only to this test's isolated owned label.
  const [bootoutError] = await tryCatch(() => {
    return execute("/bin/launchctl", [
      "bootout",
      `gui/${process.getuid?.()}/${label}`,
    ]);
  });
  if (bootoutError) {
    const missing = z
      .object({ code: z.union([z.literal(3), z.literal(113)]) })
      .safeParse(bootoutError);
    if (!missing.success) {
      throw bootoutError;
    }
  }
  if (pid) {
    await expect.poll(() => processGone(pid), { timeout: 15_000 }).toBe(true);
  }
  await rm(join(homedir(), "Library", "LaunchAgents", `${label}.plist`), {
    force: true,
  });
  const remaining = await jobPid(label);
  expect(remaining).toBeUndefined();
}
async function successful(args: string[]) {
  const result = await cli(args);
  expect(result.code, result.stderr).toBe(0);
  return result;
}
async function serviceStatus(flags: string[]) {
  const result = await successful(["status", ...flags]);
  return JSON.parse(result.stdout);
}

async function copyServiceRelease(directory: string, includeServer = true) {
  const { cp, mkdir, symlink } = await import("node:fs/promises");
  const sourceCli = dirname(dirname(installationCliPath));
  const apps = join(directory, "operator release", "apps");
  for (const app of includeServer ? ["cli", "server"] : ["cli"]) {
    const source = join(dirname(sourceCli), app);
    const destination = join(apps, app);
    await mkdir(destination, { recursive: true });
    await cp(join(source, "dist"), join(destination, "dist"), {
      recursive: true,
    });
    await cp(join(source, "package.json"), join(destination, "package.json"));
    await symlink(
      join(source, "node_modules"),
      join(destination, "node_modules"),
    );
  }
  return {
    cli: join(apps, "cli", "dist", "main.js"),
    host: join(apps, "cli", "dist", "service-host.js"),
    server: join(apps, "server", "dist", "runtime", "start.js"),
  };
}

test("a local LaunchAgent starts, stops and preserves its installation", async ({
  installation,
}) => {
  test.skip(process.platform !== "darwin", "actual macOS LaunchAgent");
  test.setTimeout(90_000);
  const serviceDir = join(installation.directory, "service & config");
  const flags = [`--service-dir=${serviceDir}`];
  try {
    const result = await cli([
      "install",
      ...flags,
      "--data-dir",
      installation.dataDir,
      "--port",
      String(installation.port),
      "--origin",
      installation.url,
      "--activity-trusted-proxies",
      "127.0.0.1,::1",
    ]);
    expect(result.code, result.stderr).toBe(0);
    const installed = JSON.parse(result.stdout);
    expect(installed).toMatchObject({
      installed: true,
      loaded: true,
      running: true,
      ready: true,
    });
    const before = await installation.status();
    const statusReceipt = await serviceStatus(flags);
    expect(statusReceipt).toMatchObject({
      ready: true,
      installationId: before.installationId,
    });
    await successful(["stop", ...flags]);
    const stoppedReceipt = await serviceStatus(flags);
    expect(stoppedReceipt).toMatchObject({
      installed: true,
      loaded: false,
      running: false,
      ready: false,
    });
    await successful(["start", ...flags]);
    const restartedStatus = await installation.status();
    expect(restartedStatus).toEqual(before);
    await successful(["restart", ...flags]);
    const replacedStatus = await installation.status();
    expect(replacedStatus).toEqual(before);
    await successful(["uninstall", ...flags]);
    const removedReceipt = await serviceStatus(flags);
    expect(removedReceipt).toMatchObject({
      installed: false,
      loaded: false,
      running: false,
    });
    const foreground = installation.serve();
    await foreground.ready();
    const foregroundStatus = await installation.status();
    expect(foregroundStatus).toEqual(before);
  } finally {
    await cleanup(serviceDir);
  }
});

test("unsafe service logs cannot stop or redirect a running owned Agent", async ({
  installation,
}) => {
  test.skip(process.platform !== "darwin", "actual macOS LaunchAgent");
  test.setTimeout(90_000);
  const { readFile, rename, symlink, unlink, writeFile } = await import(
    "node:fs/promises"
  );
  const serviceDir = join(installation.directory, "unsafe-service");
  const flags = ["--service-dir", serviceDir];
  const result = await cli([
    "install",
    ...flags,
    "--data-dir",
    installation.dataDir,
    "--port",
    String(installation.port),
  ]);
  expect(result.code, result.stderr).toBe(0);
  const log = join(serviceDir, "stderr.log");
  const original = `${log}.original`;
  const external = join(installation.directory, "unrelated");
  await writeFile(external, "unrelated-private-canary", { mode: 0o600 });
  await rename(log, original);
  await symlink(external, log);
  try {
    const stopped = await cli(["stop", ...flags]);
    expect(stopped.code, stopped.stdout).toBe(1);
    expect(JSON.parse(stopped.stderr).error.code).toBe("SERVICE_UNSAFE");
    const response = await fetch(`${installation.url}/health/ready`);
    expect(response.status).toBe(200);
    const unrelated = await readFile(external, "utf8");
    expect(unrelated).toBe("unrelated-private-canary");
  } finally {
    await unlink(log);
    await rename(original, log);
    await cleanup(serviceDir);
  }
});

test("service controls refuse a different loaded job even beside matching owned files", async ({
  installation,
}) => {
  test.skip(process.platform !== "darwin", "actual macOS LaunchAgent");
  test.setTimeout(90_000);
  const { writeFile } = await import("node:fs/promises");
  const serviceDir = join(installation.directory, "collision-service");
  const flags = ["--service-dir", serviceDir];
  const installed = await cli([
    "install",
    ...flags,
    "--data-dir",
    installation.dataDir,
    "--port",
    String(installation.port),
  ]);
  expect(installed.code, installed.stderr).toBe(0);
  const { label } = JSON.parse(installed.stdout) as { label: string };
  const target = `gui/${process.getuid?.()}/${label}`;
  const rogue = join(installation.directory, "other-job.plist");
  await writeFile(
    rogue,
    `<?xml version="1.0"?><plist version="1.0"><dict><key>Label</key><string>${label}</string><key>ProgramArguments</key><array><string>/bin/sleep</string><string>300</string></array><key>RunAtLoad</key><true/></dict></plist>`,
    { mode: 0o600 },
  );
  try {
    await successful(["stop", ...flags]);
    await execute("/bin/launchctl", [
      "bootstrap",
      `gui/${process.getuid?.()}`,
      rogue,
    ]);
    await expect
      .poll(async () => {
        const table = await execute("/bin/launchctl", ["list"]);
        return table.stdout.includes(label);
      })
      .toBe(true);
    const result = await cli(["stop", ...flags]);
    expect(result.code, result.stdout).toBe(1);
    expect(JSON.parse(result.stderr).error.code).toBe("SERVICE_COLLISION");
    await execute("/bin/launchctl", ["print", target]);
  } finally {
    await cleanup(serviceDir);
  }
});

test("a disconnected PTY and a process crash preserve saved credentials and Owner access", async ({
  installation,
  page,
}) => {
  test.skip(process.platform !== "darwin", "actual macOS LaunchAgent");
  test.setTimeout(120_000);
  const { upstreamFixture } = await import("./upstream.js");
  const { identifier, password, login, issue, browserHeaders } = await import(
    "./management.js"
  );
  const { readFile } = await import("node:fs/promises");
  const upstream = await upstreamFixture();
  const serviceDir = join(installation.directory, "terminal-service");
  const flags = ["--service-dir", serviceDir];
  let consumer: Awaited<ReturnType<typeof controlledClient>> | undefined;
  const consumerSecrets: string[] = [];
  const setup = await installation.setupOwner(identifier, password);
  expect(setup.code, setup.stderr).toBe(0);
  const created = await installation
    .launch(
      [
        "connection",
        "create",
        "--data-dir",
        installation.dataDir,
        "--input-stdin",
        "--json",
      ],
      false,
      JSON.stringify({
        password,
        connection: {
          name: "Native memories",
          providerName: "Memories",
          endpoint: upstream.endpoint,
          network: "internal",
          allowPlaintextCredentials: true,
          protocolVersion: "2026-07-28",
          credential: {
            type: "bearer",
            secret: "private-account-secret-canary",
          },
        },
      }),
    )
    .result();
  expect(created.code, created.stderr).toBe(0);
  const connection = JSON.parse(created.stdout) as { id: string };
  try {
    // The fixture owns a real PTY. Its successful exit closes that terminal before any following request.
    const [terminalError, terminal] = await tryCatch(() => {
      return execute(
        "/usr/bin/python3",
        [
          fileURLToPath(new URL("./fixtures/pty-command.py", import.meta.url)),
          process.execPath,
          installationCliPath,
          "service",
          "install",
          ...flags,
          "--data-dir",
          installation.dataDir,
          "--port",
          String(installation.port),
          "--origin",
          installation.url,
          "--dev-consumer-oauth",
          "--json",
        ],
        {
          timeout: 40_000,
          cwd: "/",
          env: { HOME: process.env.HOME, PATH: "/usr/bin:/bin" },
        },
      );
    });
    if (terminalError) {
      const captured = z
        .object({ code: z.unknown(), stdout: z.string(), stderr: z.string() })
        .parse(terminalError);
      throw new Error(
        `PTY command failed (${String(captured.code)}): ${captured.stdout} ${captured.stderr}`,
      );
    }
    const receipt = JSON.parse(terminal.stdout.trim());
    expect(receipt.ready).toBe(true);
    const before = await installation.status();
    await page.goto(`${installation.url}/login`);
    await page.getByLabel("Email", { exact: true }).fill(identifier);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Connections", exact: true }),
    ).toBeVisible();
    const cookie = await login(installation.url);
    const credential = await issue(installation.url, cookie);
    const cliDir = join(installation.directory, "profiles");
    const enrolledManagement = await installation
      .launch(
        [
          "auth",
          "login",
          "--url",
          installation.url,
          "--profile",
          "native",
          "--cli-dir",
          cliDir,
          "--token-stdin",
          "--json",
        ],
        false,
        credential.token,
      )
      .result();
    expect(enrolledManagement.code).toBe(0);
    const probe = () => {
      return installation
        .launch([
          "connection",
          "probe",
          "--profile",
          "native",
          "--cli-dir",
          cliDir,
          "--id",
          connection.id,
          "--json",
        ])
        .result();
    };
    const probeResult = await probe();
    expect(probeResult.code).toBe(0);
    const headers = browserHeaders(installation.url, cookie);
    const groupResponse = await fetch(
      `${installation.url}/api/management/v1/access-groups`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ name: "Native consumers" }),
      },
    );
    expect(groupResponse.status).toBe(200);
    const groupBody: unknown = await groupResponse.json();
    const group = z
      .object({ id: z.string(), revision: z.number() })
      .parse(groupBody);
    const reveal = await fetch(
      `${installation.url}/api/management/v1/access-groups/${group.id}/enrollment/reveal`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ currentPassword: password }),
      },
    );
    expect(reveal.status).toBe(200);
    const enrollmentBody: unknown = await reveal.json();
    const enrollment = z
      .object({ enrollmentPassword: z.string() })
      .parse(enrollmentBody);
    consumerSecrets.push(enrollment.enrollmentPassword);
    const grant = await fetch(
      `${installation.url}/api/management/v1/access-groups/${group.id}/grants/${connection.id}`,
      {
        method: "PUT",
        headers,
        body: JSON.stringify({ revision: group.revision, mode: "all" }),
      },
    );
    expect(grant.status).toBe(200);
    const resource = `${installation.url}/mcp/${group.id}`;
    consumer = await controlledClient(
      installation.url,
      "Native lifecycle consumer",
    );
    let tokens = await consumer.enroll(
      page,
      resource,
      enrollment.enrollmentPassword,
    );
    consumerSecrets.push(tokens.access_token, tokens.refresh_token);
    const callConsumer = async () => {
      if (!consumer) {
        throw new Error("Consumer not enrolled");
      }
      const refreshed = await consumer.refresh(tokens.refresh_token, resource);
      expect(refreshed.status).toBe(200);
      const refreshedBody: unknown = await refreshed.json();
      tokens = z
        .object({
          access_token: z.string(),
          refresh_token: z.string(),
          expires_in: z.number(),
        })
        .parse(refreshedBody);
      consumerSecrets.push(tokens.access_token, tokens.refresh_token);
      const client = new Client({
        name: "Native lifecycle caller",
        version: "1.0",
      });
      try {
        await client.connect(
          new StreamableHTTPClientTransport(new URL(resource), {
            requestInit: {
              headers: { Authorization: `Bearer ${tokens.access_token}` },
            },
          }),
        );
        const result = await client.callTool({
          name: "patchbay.search",
          arguments: { query: "search" },
        });
        const discovery = z
          .object({
            items: z.array(
              z.object({
                connectionId: z.string(),
                toolId: z.string(),
                definitionFingerprint: z.string(),
              }),
            ),
          })
          .parse(result.structuredContent);
        const tool = discovery.items.find(
          (item) => item.connectionId === connection.id,
        );
        expect(tool).toBeDefined();
        const called = await client.callTool({
          name: "patchbay.call",
          arguments: { ...tool, arguments: { query: "invoice" } },
        });
        expect(called.content).toEqual([
          { type: "text", text: "Selected account result" },
        ]);
      } finally {
        await client.close();
      }
    };
    await callConsumer();
    await page.goto(`${installation.url}/connections`);
    const recovery = await installation
      .launch(
        [
          "owner",
          "recover",
          "--data-dir",
          installation.dataDir,
          "--identifier",
          identifier,
          "--yes",
          "--password-stdin",
          "--json",
        ],
        false,
        "replacement-owner-password",
      )
      .result();
    expect(recovery.code).toBe(1);
    expect(JSON.parse(recovery.stderr).error.code).toBe("INSTALLATION_BUSY");
    await successful(["restart", ...flags]);
    const restartedProbe = await probe();
    expect(restartedProbe.code).toBe(0);
    await callConsumer();
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Connections", exact: true }),
    ).toBeVisible();
    for (const boundary of [
      "foreground-child",
      "service-adapter",
      "launchd-job",
    ]) {
      const original = await ownedProcessTree(receipt.label);
      const target =
        boundary === "foreground-child"
          ? original.server
          : boundary === "service-adapter"
            ? original.adapter
            : original.job;
      process.kill(target, "SIGKILL");
      await expect
        .poll(
          async () => {
            const pid = await jobPid(receipt.label);
            return pid !== undefined && pid !== original.job;
          },
          { timeout: 20_000 },
        )
        .toBe(true);
      await expect
        .poll(
          async () => {
            const exits = await Promise.all(
              original.pids.map((pid) => processGone(pid)),
            );
            return exits.every((exited) => exited);
          },
          { timeout: 15_000 },
        )
        .toBe(true);
      await expect
        .poll(
          async () => {
            const status = await cli(["status", ...flags]);
            return status.code === 0 && JSON.parse(status.stdout).ready;
          },
          { timeout: 20_000 },
        )
        .toBe(true);
      const observedStatus = await installation.status();
      expect(observedStatus).toEqual(before);
      const crashProbe = await probe();
      expect(crashProbe.code).toBe(0);
      await callConsumer();
    }
    expect(
      upstream.calls
        .filter((call) => call.method === "tools/list")
        .every((call) => {
          return call.authorization === "Bearer private-account-secret-canary";
        }),
    ).toBe(true);
    const files = ["service.json", "stdout.log", "stderr.log"];
    for (const file of files) {
      const contents = await readFile(join(serviceDir, file), "utf8");
      for (const secret of [
        password,
        credential.token,
        "private-account-secret-canary",
        ...consumerSecrets,
      ]) {
        expect(contents).not.toContain(secret);
      }
    }
    const { homedir } = await import("node:os");
    const contents = await readFile(
      join(homedir(), "Library", "LaunchAgents", `${receipt.label}.plist`),
      "utf8",
    );
    expect(contents).not.toContain(credential.token);
    expect(contents).not.toContain(password);
    await successful(["stop", ...flags]);
    const stoppedProbe = await installation
      .launch(
        [
          "connection",
          "probe",
          "--data-dir",
          installation.dataDir,
          "--id",
          connection.id,
          "--input-stdin",
          "--json",
        ],
        false,
        JSON.stringify({ password }),
      )
      .result();
    expect(stoppedProbe.code).toBe(0);
  } finally {
    await cleanup(serviceDir);
    await consumer?.close();
    await upstream.close();
  }
});

test("native configuration rejects remote control, invalid origins, busy ports and locked data before publication", async ({
  installation,
}) => {
  test.skip(process.platform !== "darwin", "actual macOS LaunchAgent");
  test.setTimeout(90_000);
  const { access } = await import("node:fs/promises");
  const serviceDir = join(installation.directory, "failure-service");
  const flags = [
    "--service-dir",
    serviceDir,
    "--data-dir",
    installation.dataDir,
    "--port",
    String(installation.port),
  ];
  for (const target of [
    ["--url", "https://remote.example"],
    ["--profile", "remote"],
  ]) {
    const remote = await cli(["install", ...flags, ...target]);
    expect(remote.code).toBe(1);
    expect(JSON.parse(remote.stderr).error.code).toBe("LOCAL_ONLY");
  }
  for (const invalid of [
    ["--origin", "https://secret@example.com"],
    ["--port", "banana"],
  ]) {
    const result = await cli(["install", ...flags, ...invalid]);
    expect(result.code).toBe(1);
    expect(JSON.parse(result.stderr).error.code).toBe("CONFIG_INVALID");
    expect(result.stderr).not.toContain("secret@example.com");
    await expect(access(serviceDir)).rejects.toThrow();
  }
  try {
    await successful(["install", ...flags, "--host", "0.0.0.0"]);
    expect((await installation.status()).ready).toBe(true);
    await successful(["uninstall", "--service-dir", serviceDir]);
  } finally {
    await cleanup(serviceDir);
  }
  const server = installation.serve();
  await server.ready();
  const busy = await cli(["install", ...flags]);
  expect(busy.code).toBe(1);
  expect(JSON.parse(busy.stderr).error.code).toBe("LISTEN_FAILED");
  const contender = await createInstallation();
  try {
    const locked = await cli([
      "install",
      ...flags,
      "--port",
      String(contender.port),
    ]);
    expect(locked.code).toBe(1);
    expect(JSON.parse(locked.stderr).error.code).toBe("INSTALLATION_BUSY");
    await expect(access(serviceDir)).rejects.toThrow();
  } finally {
    await contender.dispose();
  }
});

test("unsupported native commands are actionable without creating host state", async ({
  installation,
}) => {
  test.skip(
    process.platform === "darwin",
    "requires a real unsupported OS runtime",
  );
  const { access } = await import("node:fs/promises");
  const serviceDir = join(installation.directory, "no-native-service");
  for (const operation of [
    "install",
    "status",
    "start",
    "stop",
    "restart",
    "uninstall",
  ]) {
    const result = await cli([operation, "--service-dir", serviceDir]);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe("");
    expect(JSON.parse(result.stderr).error).toMatchObject({
      code: "SERVICE_UNSUPPORTED",
      message: expect.stringMatching(/foreground.*host supervisor.*Docker/),
    });
    await expect(access(serviceDir)).rejects.toThrow();
  }
});

test("native stop drains an admitted request and keeps exclusive ownership until it closes", async ({
  installation,
}) => {
  test.skip(process.platform !== "darwin", "actual macOS LaunchAgent");
  test.setTimeout(90_000);
  const { createConnection } = await import("node:net");
  const serviceDir = join(installation.directory, "drain-service");
  const flags = ["--service-dir", serviceDir];
  let request: ReturnType<typeof createConnection> | undefined;
  try {
    const installed = await cli([
      "install",
      ...flags,
      "--data-dir",
      installation.dataDir,
      "--port",
      String(installation.port),
    ]);
    expect(installed.code, installed.stderr).toBe(0);
    request = createConnection({ port: installation.port, host: "127.0.0.1" });
    await once(request, "connect");
    let response = "";
    request.on("data", (data) => {
      response += data;
    });
    const ended = once(request, "end");
    request.write(
      "GET /api/installation/status HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n",
    );
    await installation.status();
    const stopped = cli(["stop", ...flags]);
    await expect
      .poll(async () => {
        const probe = createConnection(installation.port, "127.0.0.1");
        const [error] = await tryCatch(() => once(probe, "connect"));
        probe.destroy();
        return error !== null;
      })
      .toBe(true);
    const contender = await createInstallation();
    try {
      const rejected = await installation
        .serve(["--port", String(contender.port)])
        .result();
      expect(rejected.code).toBe(1);
      expect(JSON.parse(rejected.stderr).error.code).toBe("INSTALLATION_BUSY");
    } finally {
      await contender.dispose();
    }
    request.end("\r\n");
    await ended;
    expect(response).toContain("HTTP/1.1 200");
    const stoppedResult = await stopped;
    expect(stoppedResult.code).toBe(0);
    await successful(["start", ...flags]);
  } finally {
    request?.destroy();
    await cleanup(serviceDir);
  }
});

test("a missing release entry fails before publishing an Agent or creating data", async ({
  installation,
}) => {
  test.skip(process.platform !== "darwin", "actual macOS LaunchAgent");
  const { access } = await import("node:fs/promises");
  const copied = await copyServiceRelease(installation.directory, false);
  const serviceDir = join(installation.directory, "missing-release-service");
  const [releaseError, releaseResult] = await tryCatch(() => {
    return execute(
      process.execPath,
      [
        copied.cli,
        "service",
        "install",
        "--service-dir",
        serviceDir,
        "--data-dir",
        installation.dataDir,
        "--json",
      ],
      { env: { HOME: process.env.HOME, PATH: "/usr/bin:/bin" } },
    );
  });
  const result = releaseError
    ? z
        .object({ code: z.number(), stdout: z.string(), stderr: z.string() })
        .parse(releaseError)
    : { code: 0, ...releaseResult };
  expect(result.code).toBe(1);
  expect(JSON.parse(result.stderr).error.code).toBe(
    "SERVICE_RUNTIME_UNAVAILABLE",
  );
  await expect(access(serviceDir)).rejects.toThrow();
  await expect(access(installation.dataDir)).rejects.toThrow();
});

test("an unexpected non-signal foreground exit after readiness restarts the same installation", async ({
  installation,
}, testInfo) => {
  test.skip(process.platform !== "darwin", "actual macOS LaunchAgent");
  test.setTimeout(90_000);
  const { cp, readFile, writeFile } = await import("node:fs/promises");
  const copied = await copyServiceRelease(installation.directory);
  const entry = copied.server;
  const marker = join(installation.directory, "operator-failure");
  const original = await readFile(entry, "utf8");
  // Operator file fault in a private copy of the actual running server, without production hooks.
  await writeFile(
    entry,
    `import { existsSync as failRequested, unlinkSync as consumeFailure } from "node:fs";\nconst operatorFailureTimer = setInterval(() => { if (failRequested(${JSON.stringify(marker)})) { consumeFailure(${JSON.stringify(marker)}); process.exit(23); } }, 50); operatorFailureTimer.unref();\n${original}`,
  );
  const serviceDir = join(installation.directory, "nonzero-service");
  try {
    const installed = await execute(
      process.execPath,
      [
        copied.cli,
        "service",
        "install",
        "--service-dir",
        serviceDir,
        "--data-dir",
        installation.dataDir,
        "--port",
        String(installation.port),
        "--json",
      ],
      {
        env: { HOME: process.env.HOME, PATH: "/usr/bin:/bin" },
        timeout: 40_000,
      },
    );
    const receipt = JSON.parse(installed.stdout);
    expect(receipt.ready).toBe(true);
    const before = await installation.status();
    const originalPid = await jobPid(receipt.label);
    await writeFile(marker, "exit-once-after-ready");
    await expect.poll(() => existsSync(marker)).toBe(false);
    await expect
      .poll(
        async () => {
          const pid = await jobPid(receipt.label);
          return pid !== undefined && pid !== originalPid;
        },
        { timeout: 20_000 },
      )
      .toBe(true);
    await expect
      .poll(
        async () => {
          const status = await cli(["status", "--service-dir", serviceDir]);
          return status.code === 0 && JSON.parse(status.stdout).ready;
        },
        { timeout: 20_000 },
      )
      .toBe(true);
    const recoveredStatus = await installation.status();
    expect(recoveredStatus).toEqual(before);
  } finally {
    const { writeFile, readdir, mkdir } = await import("node:fs/promises");
    const evidence = testInfo.outputPath("native-fault");
    await mkdir(evidence, { recursive: true });
    const names = await readdir(serviceDir);
    for (const name of names) {
      await cp(join(serviceDir, name), join(evidence, name));
    }
    const table = await execute("/bin/launchctl", ["list"]);
    const lines = table.stdout
      .split("\n")
      .filter((line) => line.includes("io.patchbay."));
    await writeFile(join(evidence, "launchctl-list.txt"), lines.join("\n"));
    const processes = await execute("/bin/ps", ["-axo", "pid=,ppid=,command="]);
    const owned = processes.stdout
      .split("\n")
      .filter((line) => line.includes(installation.directory));
    await writeFile(join(evidence, "owned-processes.txt"), owned.join("\n"));
    await cleanup(serviceDir);
  }
});

test("a missing adapter on automatic restart stops without a persistent startup loop", async ({
  installation,
}) => {
  test.skip(process.platform !== "darwin", "actual macOS LaunchAgent");
  test.setTimeout(90_000);
  const { rename } = await import("node:fs/promises");
  const copied = await copyServiceRelease(installation.directory);
  const serviceDir = join(installation.directory, "missing-adapter-service");
  const flags = ["--service-dir", serviceDir];
  try {
    const installed = await execute(
      process.execPath,
      [
        copied.cli,
        "service",
        "install",
        ...flags,
        "--data-dir",
        installation.dataDir,
        "--port",
        String(installation.port),
        "--json",
      ],
      {
        env: { HOME: process.env.HOME, PATH: "/usr/bin:/bin" },
        timeout: 40_000,
      },
    );
    const receipt = JSON.parse(installed.stdout);
    expect(receipt.ready).toBe(true);
    const original = await ownedProcessTree(receipt.label);
    await rename(copied.host, `${copied.host}.unavailable`);
    process.kill(original.job, "SIGKILL");
    await expect
      .poll(
        async () => {
          const observed = await jobObservation(receipt.label);
          return observed?.pid === "-" && observed.exitStatus === "0";
        },
        { timeout: 20_000 },
      )
      .toBe(true);
    await expect
      .poll(async () => {
        const stopped = await Promise.all(
          original.pids.map((pid) => processGone(pid)),
        );
        return stopped.every((value) => value);
      })
      .toBe(true);
    const failed = await serviceStatus(flags);
    expect(failed).toMatchObject({
      installed: true,
      loaded: true,
      running: false,
      ready: false,
      state: "failed",
    });
    await rename(`${copied.host}.unavailable`, copied.host);
    // This test owns the failed label; an operator must inspect an uncertain pid-less job first.
    await execute(
      "/bin/launchctl",
      ["bootout", `gui/${process.getuid?.()}/${receipt.label}`],
      { timeout: 10_000 },
    );
    await successful(["start", ...flags]);
  } finally {
    await cleanup(serviceDir);
  }
});

test("native service preserves its restricted public ingress through stop and restart", async ({
  installation,
}) => {
  test.skip(process.platform !== "darwin", "actual macOS LaunchAgent");
  test.setTimeout(90_000);
  const app = await consumerInstallation(installation);
  const group = await app.group("Hosted consumer");
  const publicPort = await createInstallation();
  const serviceDir = join(installation.directory, "public-ingress-service");
  const flags = ["--service-dir", serviceDir];
  const origin = "https://public-native.example";
  try {
    await app.server.stop();
    const installed = await cli([
      "install",
      ...flags,
      "--data-dir",
      installation.dataDir,
      "--port",
      String(installation.port),
      "--origin",
      installation.url,
      "--dev-consumer-oauth",
      "--public-origin",
      origin,
      "--public-access-group",
      group.id,
      "--public-port",
      String(publicPort.port),
    ]);
    expect(installed.code, installed.stderr).toBe(0);
    expect(JSON.parse(installed.stdout)).toMatchObject({
      ready: true,
      running: true,
    });
    const metadata = () =>
      httpRequest(
        `${publicPort.url}/.well-known/oauth-protected-resource/mcp/${group.id}`,
        { headers: { Host: new URL(origin).host } },
      );
    const initial = await metadata();
    expect(initial.status).toBe(200);
    expect(await initial.json()).toMatchObject({
      resource: `${origin}/mcp/${group.id}`,
    });
    expect(
      (
        await httpRequest(`${publicPort.url}/connections`, {
          headers: { Host: new URL(origin).host },
        })
      ).status,
    ).toBe(404);
    await successful(["stop", ...flags]);
    await expect(metadata()).rejects.toThrow();
    await successful(["start", ...flags]);
    expect((await metadata()).status).toBe(200);
    await successful(["restart", ...flags]);
    expect((await metadata()).status).toBe(200);
    expect(await serviceStatus(flags)).toMatchObject({
      ready: true,
      running: true,
    });
    const inspected = await fetch(
      `${app.origin}/api/management/v1/access-groups/${group.id}`,
      { headers: app.headers },
    );
    expect(inspected.status).toBe(200);
  } finally {
    await cleanup(serviceDir);
    await publicPort.dispose();
  }
});

test("native service preserves the collaborative Bot selector and loopback listener", async ({
  installation,
  page,
}) => {
  test.skip(process.platform !== "darwin", "actual macOS LaunchAgent");
  test.setTimeout(90_000);
  const { readFile, writeFile } = await import("node:fs/promises");
  const copied = await copyServiceRelease(installation.directory);
  // Supply fixture credentials only to this isolated job. The setup browser
  // already used the controlled provider before the native service starts.
  const host = await readFile(copied.host, "utf8");
  await writeFile(
    copied.host,
    `process.env.PATCHBAY_GITHUB_CLIENT_ID = "fixture-id";
process.env.PATCHBAY_GITHUB_CLIENT_SECRET = "fixture-secret";
${host}`,
  );
  const app = await botInstallation(installation);
  const endpoint = await createInstallation();
  const serviceDir = join(installation.directory, "bot-ingress-service");
  const flags = ["--service-dir", serviceDir];
  const publicHost = "pilot-native.example";
  try {
    await app.claim(page);
    await createBot(page, "Native Bot");
    const botId = new URL(page.url()).pathname.split("/").at(-1) ?? "";
    const token = await issueBotToken(page, "Native connector", "Never");
    await app.stop();
    const installed = await cli(
      [
        "install",
        ...flags,
        "--data-dir",
        installation.dataDir,
        "--port",
        String(installation.port),
        "--origin",
        installation.url,
        "--dev-consumer-oauth",
        "--public-origin",
        `https://${publicHost}`,
        "--public-port",
        String(endpoint.port),
        "--public-bot",
        botId,
      ],
      copied.cli,
    );
    expect(installed.code, installed.stderr).toBe(0);
    const list = () => {
      return httpRequest(`${endpoint.url}/mcp`, {
        method: "POST",
        headers: {
          Host: publicHost,
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      });
    };
    const original = await list();
    expect(original.status).toBe(200);
    const tools = await original.text();
    expect(tools).toContain("patchbay.search");
    await successful(["stop", ...flags]);
    await expect(list()).rejects.toThrow();
    await successful(["start", ...flags]);
    const started = await list();
    expect(started.status).toBe(200);
    await successful(["restart", ...flags]);
    const restarted = await list();
    expect(restarted.status).toBe(200);
  } finally {
    await cleanup(serviceDir);
    await endpoint.dispose();
    await app.close();
  }
});
