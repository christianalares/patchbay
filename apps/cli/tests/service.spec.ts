import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { z } from "zod";
import { controlledClient } from "./consumer-client.js";
import { expect, installationCliPath, test } from "./installation.js";

const execute = promisify(execFile);
async function cli(args: string[]) {
  const env = { ...process.env };
  delete env.FORCE_COLOR;
  delete env.NO_COLOR;
  for (const key of Object.keys(env)) {
    if (key.startsWith("PATCHBAY_")) {
      delete env[key];
    }
  }
  try {
    const result = await execute(
      process.execPath,
      [installationCliPath, "service", ...args, "--json"],
      { timeout: 40_000, env, cwd: "/" },
    );
    return { code: 0, ...result };
  } catch (error) {
    const failure = error as Error & {
      code: number;
      stdout: string;
      stderr: string;
    };
    return {
      code: failure.code,
      stdout: failure.stdout,
      stderr: failure.stderr,
    };
  }
}

async function jobPid(label: string) {
  const listed = await execute("/bin/launchctl", ["list"]);
  const row = listed.stdout
    .split("\n")
    .map((line) => line.trim().split(/\s+/))
    .find((parts) => parts[2] === label);
  return row?.[0] && /^\d+$/.test(row[0]) ? Number(row[0]) : undefined;
}
async function cleanup(serviceDir: string) {
  const { realpath, rm } = await import("node:fs/promises");
  const canonical = join(
    await realpath(dirname(serviceDir)),
    basename(serviceDir),
  );
  const label = `io.patchbay.${createHash("sha256").update(canonical).digest("hex").slice(0, 24)}`;
  await cli(["uninstall", "--service-dir", serviceDir]);
  // Emergency cleanup belongs to the test fixture, including deliberately damaged/failed jobs.
  const pid = await jobPid(label);
  await execute("/bin/launchctl", [
    "bootout",
    `gui/${process.getuid?.()}/${label}`,
  ]).catch(() => undefined);
  if (pid) {
    await expect
      .poll(
        () => {
          try {
            process.kill(pid, 0);
            return false;
          } catch {
            return true;
          }
        },
        { timeout: 15_000 },
      )
      .toBe(true);
  }
  await rm(join(homedir(), "Library", "LaunchAgents", `${label}.plist`), {
    force: true,
  });
  expect(await jobPid(label)).toBeUndefined();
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
    expect(JSON.parse((await cli(["status", ...flags])).stdout)).toMatchObject({
      ready: true,
      installationId: before.installationId,
    });
    expect((await cli(["stop", ...flags])).code).toBe(0);
    expect(JSON.parse((await cli(["status", ...flags])).stdout)).toMatchObject({
      installed: true,
      loaded: false,
      running: false,
      ready: false,
    });
    expect((await cli(["start", ...flags])).code).toBe(0);
    expect(await installation.status()).toEqual(before);
    expect((await cli(["restart", ...flags])).code).toBe(0);
    expect(await installation.status()).toEqual(before);
    expect((await cli(["uninstall", ...flags])).code).toBe(0);
    expect(JSON.parse((await cli(["status", ...flags])).stdout)).toMatchObject({
      installed: false,
      loaded: false,
      running: false,
    });
    const foreground = installation.serve();
    await foreground.ready();
    expect(await installation.status()).toEqual(before);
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
    expect((await fetch(`${installation.url}/health/ready`)).status).toBe(200);
    expect(await readFile(external, "utf8")).toBe("unrelated-private-canary");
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
    expect((await cli(["stop", ...flags])).code).toBe(0);
    await execute("/bin/launchctl", [
      "bootstrap",
      `gui/${process.getuid?.()}`,
      rogue,
    ]);
    await expect
      .poll(async () =>
        (await execute("/bin/launchctl", ["list"])).stdout.includes(label),
      )
      .toBe(true);
    const result = await cli(["stop", ...flags]);
    expect(result.code, result.stdout).toBe(1);
    expect(JSON.parse(result.stderr).error.code).toBe("SERVICE_COLLISION");
    await execute("/bin/launchctl", ["print", target]);
  } finally {
    await execute("/bin/launchctl", ["bootout", target]).catch(() => undefined);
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
    const terminal = await execute(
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
    ).catch((error: { code: unknown; stdout: string; stderr: string }) => {
      throw new Error(
        `PTY command failed (${String(error.code)}): ${error.stdout} ${error.stderr}`,
      );
    });
    const receipt = JSON.parse(terminal.stdout.trim());
    expect(receipt.ready).toBe(true);
    const before = await installation.status();
    await page.goto(`${installation.url}/login`);
    await page.getByLabel("Owner identifier", { exact: true }).fill(identifier);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Connections", exact: true }),
    ).toBeVisible();
    const cookie = await login(installation.url);
    const credential = await issue(installation.url, cookie);
    const cliDir = join(installation.directory, "profiles");
    expect(
      (
        await installation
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
          .result()
      ).code,
    ).toBe(0);
    const probe = () =>
      installation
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
    expect((await probe()).code).toBe(0);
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
    expect((await cli(["restart", ...flags])).code).toBe(0);
    expect((await probe()).code).toBe(0);
    await callConsumer();
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Connections", exact: true }),
    ).toBeVisible();
    for (const boundary of ["foreground-child", "launchd-job"]) {
      const originalPid = await jobPid(receipt.label);
      expect(originalPid).toBeGreaterThan(0);
      const child = await execute("/usr/bin/pgrep", [
        "-P",
        String(originalPid),
      ]);
      const childPid = Number(child.stdout.trim());
      expect(childPid).toBeGreaterThan(0);
      if (boundary === "foreground-child") {
        process.kill(childPid, "SIGKILL");
      } else {
        await execute("/bin/launchctl", [
          "kill",
          "SIGKILL",
          `gui/${process.getuid?.()}/${receipt.label}`,
        ]);
      }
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
          () =>
            [originalPid, childPid].every((pid) => {
              if (!pid) {
                return false;
              }
              try {
                process.kill(pid, 0);
                return false;
              } catch {
                return true;
              }
            }),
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
      expect(await installation.status()).toEqual(before);
      expect((await probe()).code).toBe(0);
      await callConsumer();
    }
    expect(
      upstream.calls
        .filter((call) => call.method === "tools/list")
        .every(
          (call) =>
            call.authorization === "Bearer private-account-secret-canary",
        ),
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
    expect((await cli(["stop", ...flags])).code).toBe(0);
    expect(
      (
        await installation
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
          .result()
      ).code,
    ).toBe(0);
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
    ["--host", "0.0.0.0"],
  ]) {
    const result = await cli(["install", ...flags, ...invalid]);
    expect(result.code).toBe(1);
    expect(JSON.parse(result.stderr).error.code).toBe("CONFIG_INVALID");
    expect(result.stderr).not.toContain("secret@example.com");
    await expect(access(serviceDir)).rejects.toThrow();
  }
  const server = installation.serve();
  await server.ready();
  const busy = await cli(["install", ...flags]);
  expect(busy.code).toBe(1);
  expect(JSON.parse(busy.stderr).error.code).toBe("LISTEN_FAILED");
  const locked = await cli([
    "install",
    ...flags,
    "--port",
    String(installation.port + 1),
  ]);
  expect(locked.code).toBe(1);
  expect(JSON.parse(locked.stderr).error.code).toBe("INSTALLATION_BUSY");
  await expect(access(serviceDir)).rejects.toThrow();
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
  const { tryCatch } = await import("@patchbay/utils");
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
    const contender = await installation
      .serve(["--port", String(installation.port + 1)])
      .result();
    expect(contender.code).toBe(1);
    expect(JSON.parse(contender.stderr).error.code).toBe("INSTALLATION_BUSY");
    request.end("\r\n");
    await ended;
    expect(response).toContain("HTTP/1.1 200");
    expect((await stopped).code).toBe(0);
    expect((await cli(["start", ...flags])).code).toBe(0);
  } finally {
    request?.destroy();
    await cleanup(serviceDir);
  }
});

test("a missing release entry fails before publishing an Agent or creating data", async ({
  installation,
}) => {
  test.skip(process.platform !== "darwin", "actual macOS LaunchAgent");
  const { access, cp, mkdir, symlink } = await import("node:fs/promises");
  const copied = join(
    installation.directory,
    "incomplete release",
    "apps",
    "cli",
  );
  await mkdir(copied, { recursive: true });
  await cp(dirname(installationCliPath), join(copied, "dist"), {
    recursive: true,
  });
  await symlink(
    join(dirname(dirname(installationCliPath)), "node_modules"),
    join(copied, "node_modules"),
  );
  const serviceDir = join(installation.directory, "missing-release-service");
  const result = await execute(
    process.execPath,
    [
      join(copied, "dist", "main.js"),
      "service",
      "install",
      "--service-dir",
      serviceDir,
      "--data-dir",
      installation.dataDir,
      "--json",
    ],
    { env: { HOME: process.env.HOME, PATH: "/usr/bin:/bin" } },
  ).then(
    (value) => ({ code: 0, ...value }),
    (error: { code: number; stdout: string; stderr: string }) => error,
  );
  expect(result.code).toBe(1);
  expect(JSON.parse(result.stderr).error.code).toBe(
    "SERVICE_RUNTIME_UNAVAILABLE",
  );
  await expect(access(serviceDir)).rejects.toThrow();
  await expect(access(installation.dataDir)).rejects.toThrow();
});
