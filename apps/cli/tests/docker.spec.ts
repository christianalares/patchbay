import { execFile } from "node:child_process";
import { createHash, randomUUID, X509Certificate } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createConnection, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import { fileURLToPath } from "node:url";
import { chromium, expect, test } from "@playwright/test";
import { controlledClient } from "./consumer-client.js";
import {
  browserHeaders,
  identifier,
  issue,
  login,
  password,
} from "./management.js";
import { createTlsProxy } from "./tls-proxy.js";

const image = process.env.PATCHBAY_DOCKER_IMAGE;
const platform = process.env.PATCHBAY_DOCKER_PLATFORM;
const root = fileURLToPath(new URL("../../../", import.meta.url));
const cli = fileURLToPath(new URL("../dist/main.js", import.meta.url));

function command(
  program: string,
  args: string[],
  input?: string,
  env = process.env,
) {
  return new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
    const child = execFile(
      program,
      args,
      { env, timeout: 90_000, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          reject(error);
        } else {
          resolve({ stdout: stdout.trim(), stderr: stderr.trim() });
        }
      },
    );
    child.stdin?.end(input);
  });
}

async function availablePort() {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Expected TCP port");
  }
  server.close();
  await once(server, "close");
  return address.port;
}

async function rpc(
  resource: string,
  token: string,
  name: string,
  args: unknown = {},
  signal?: AbortSignal,
) {
  const response = await fetch(resource, {
    signal: signal ?? null,
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${token}`,
      "MCP-Protocol-Version": "2025-06-18",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 10,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  expect(response.status).toBe(200);
  const text = await response.text();
  const payload = response.headers
    .get("content-type")
    ?.includes("text/event-stream")
    ? text
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5))
        .join("\n")
    : text;
  return JSON.parse(payload);
}

test("Docker Compose preserves credentials and consumer authority across restart and replacement", async () => {
  test.skip(
    !image || !platform,
    "Select a built image and target platform explicitly",
  );
  test.setTimeout(240_000);
  const name = `patchbay-docker-${randomUUID()}`;
  const volume = `${name}-data`;
  const network = `${name}-network`;
  const upstream = `${name}-upstream`;
  const temporary = await mkdtemp(join(tmpdir(), "patchbay-docker-"));
  const port = await availablePort();
  const proxy = await createTlsProxy(
    temporary,
    `http://127.0.0.1:${port}`,
    "127.0.0.1",
  );
  const origin = proxy.origin;
  const cert = await readFile(proxy.certPath, "utf8");
  const originalTrust = getCACertificates("default");
  setDefaultCACertificates([...originalTrust, cert]);
  // Trust only this disposable certificate's public key in Chromium.
  const spki = new X509Certificate(cert).publicKey.export({
    type: "spki",
    format: "der",
  });
  const pin = createHash("sha256").update(spki).digest("base64");
  const browser = await chromium.launch({
    args: [`--ignore-certificate-errors-spki-list=${pin}`],
  });
  const page = await browser.newPage();
  const env = {
    ...process.env,
    PATCHBAY_IMAGE: image,
    PATCHBAY_ORIGIN: origin,
    PATCHBAY_PUBLISH_PORT: String(port),
    PATCHBAY_PUBLISH_HOST: "127.0.0.1",
  };
  const override = join(temporary, "compose.yaml");
  await writeFile(
    override,
    `services:\n  patchbay:\n    platform: ${platform}\n    working_dir: /tmp\n    command: [serve]\nvolumes:\n  installation:\n    external: true\n    name: ${volume}\nnetworks:\n  default:\n    external: true\n    name: ${network}\n`,
  );
  const docker = async (...args: string[]) => {
    const result = await command("docker", args);
    return result.stdout;
  };
  const compose = async (args: string[], input?: string) => {
    const result = await command(
      "docker",
      [
        "compose",
        "--project-name",
        name,
        "--file",
        join(root, "compose.yaml"),
        "--file",
        override,
        ...args,
      ],
      input,
      env,
    );
    return result.stdout;
  };
  const remoteCli = async (args: string[], input?: string) => {
    const result = await command(
      process.execPath,
      [cli, ...args, "--cli-dir", join(temporary, "cli"), "--json"],
      input,
      { ...process.env, NODE_EXTRA_CA_CERTS: proxy.certPath },
    );
    return JSON.parse(result.stdout);
  };
  let client: Awaited<ReturnType<typeof controlledClient>> | undefined;
  try {
    await docker("volume", "create", volume);
    await docker("network", "create", network);
    await docker(
      "create",
      "--pull=never",
      "--platform",
      platform ?? "",
      "--name",
      upstream,
      "--network",
      network,
      "--network-alias",
      "upstream",
      "--entrypoint",
      "node",
      image ?? "",
      "/tmp/upstream.mjs",
    );
    await docker(
      "cp",
      fileURLToPath(new URL("./fixtures/docker-upstream.mjs", import.meta.url)),
      `${upstream}:/tmp/upstream.mjs`,
    );
    await docker("start", upstream);
    await compose(["config", "--quiet"]);
    await compose(
      [
        "run",
        "--rm",
        "--no-deps",
        "--no-TTY",
        "patchbay",
        "owner",
        "setup",
        "--data-dir",
        "/var/lib/patchbay",
        "--identifier",
        identifier,
        "--password-stdin",
        "--json",
      ],
      `${password}\n`,
    );
    await compose([
      "up",
      "--detach",
      "--no-build",
      "--pull",
      "never",
      "--wait",
      "--wait-timeout",
      "60",
    ]);
    const status = async () => {
      const response = await fetch(`${origin}/api/installation/status`);
      return response.json();
    };
    const original = await status();
    expect(original).toMatchObject({ ready: true, setup: "complete" });
    await page.goto(origin);
    await expect(
      page.getByText(original.installationId, { exact: false }),
    ).toBeVisible();
    const cookie = await login(origin);
    const ownerHeaders = browserHeaders(origin, cookie);
    const credential = await issue(origin, cookie, "Docker retained CLI");
    await remoteCli(
      [
        "auth",
        "login",
        "--url",
        origin,
        "--profile",
        "docker",
        "--token-stdin",
      ],
      `${credential.token}\n`,
    );
    const created = await remoteCli(
      ["connection", "create", "--profile", "docker", "--input-stdin"],
      JSON.stringify({
        connection: {
          name: "Docker Work",
          providerName: "Controlled Memories",
          endpoint: "http://upstream:8080/mcp",
          network: "internal",
          allowPlaintextCredentials: true,
          protocolVersion: "2026-07-28",
          credential: {
            type: "bearer",
            secret: "docker-account-secret-canary",
          },
        },
      }),
    );
    const connection = created;
    await remoteCli([
      "connection",
      "probe",
      "--profile",
      "docker",
      "--id",
      connection.id,
    ]);
    const groupResponse = await fetch(
      `${origin}/api/management/v1/access-groups`,
      {
        method: "POST",
        headers: ownerHeaders,
        body: JSON.stringify({ name: "Docker consumers" }),
      },
    );
    expect(groupResponse.status).toBe(200);
    const group = await groupResponse.json();
    const revealResponse = await fetch(
      `${origin}/api/management/v1/access-groups/${group.id}/enrollment/reveal`,
      {
        method: "POST",
        headers: ownerHeaders,
        body: JSON.stringify({ currentPassword: password }),
      },
    );
    expect(revealResponse.status).toBe(200);
    const reveal = await revealResponse.json();
    const grant = await fetch(
      `${origin}/api/management/v1/access-groups/${group.id}/grants/${connection.id}`,
      {
        method: "PUT",
        headers: ownerHeaders,
        body: JSON.stringify({ revision: group.revision, mode: "all" }),
      },
    );
    expect(grant.status).toBe(200);
    const resource = `${origin}/mcp/${group.id}`;
    client = await controlledClient(origin, "Docker retained consumer");
    let tokens = await client.enroll(page, resource, reveal.enrollmentPassword);
    const searched = await rpc(
      resource,
      tokens.access_token,
      "patchbay.search",
      { query: "search" },
    );
    const item = searched.result.structuredContent.items[0];
    expect(item).toMatchObject({
      connectionId: connection.id,
      connectionName: "Docker Work",
      toolName: "search",
    });
    const call = async () => {
      const result = await rpc(resource, tokens.access_token, "patchbay.call", {
        connectionId: item.connectionId,
        toolId: item.toolId,
        definitionFingerprint: item.definitionFingerprint,
        arguments: { query: "invoice" },
      });
      expect(result.result.content).toEqual([
        { type: "text", text: "Docker selected account" },
      ]);
    };
    await call();
    const container = await compose(["ps", "--quiet", "patchbay"]);
    const competitor = await command("docker", [
      "run",
      "--rm",
      "--pull=never",
      "--platform",
      platform ?? "",
      "--mount",
      `type=volume,source=${volume},target=/var/lib/patchbay`,
      "--env",
      "PATCHBAY_ORIGIN=http://localhost:3000",
      image ?? "",
    ]).then(
      () => "unexpected-success",
      (error: unknown) => String(error),
    );
    expect(competitor).toContain("INSTALLATION_BUSY");
    for (const [suffix, extra, code] of [
      ["invalid", ["--env", "PATCHBAY_PORT=banana"], "CONFIG_INVALID"],
      [
        "occupied",
        [
          "--network",
          `container:${container}`,
          "--env",
          `PATCHBAY_ORIGIN=${origin}`,
        ],
        "LISTEN_FAILED",
      ],
    ] as const) {
      const failure = await command("docker", [
        "run",
        "--rm",
        "--name",
        `${name}-${suffix}`,
        "--pull=never",
        "--platform",
        platform ?? "",
        ...extra,
        image ?? "",
      ]).then(
        () => "unexpected-success",
        (error: unknown) => String(error),
      );
      expect(failure).toContain(code);
      expect(await status()).toEqual(original);
    }
    await compose(["restart", "patchbay"]);
    await expect
      .poll(
        async () => {
          try {
            return await status();
          } catch {
            return null;
          }
        },
        { timeout: 30_000 },
      )
      .toEqual(original);
    await call();
    await compose([
      "up",
      "--detach",
      "--no-build",
      "--pull",
      "never",
      "--force-recreate",
      "--wait",
      "--wait-timeout",
      "60",
    ]);
    const replacement = await compose(["ps", "--quiet", "patchbay"]);
    expect(replacement).not.toBe(container);
    expect(await status()).toEqual(original);
    expect(
      await remoteCli([
        "connection",
        "inspect",
        "--profile",
        "docker",
        "--id",
        connection.id,
      ]),
    ).toMatchObject({ id: connection.id, name: "Docker Work" });
    const owner = await fetch(`${origin}/api/management/v1/owner`, {
      headers: ownerHeaders,
    });
    expect(owner.status).toBe(200);
    const refreshed = await client.refresh(tokens.refresh_token, resource);
    expect(refreshed.status).toBe(200);
    tokens = await refreshed.json();
    const rediscovered = await rpc(
      resource,
      tokens.access_token,
      "patchbay.search",
      { query: "search" },
    );
    expect(rediscovered.result.structuredContent.items[0]).toEqual(item);
    await call();
    const evidence = async () => {
      const value = await docker(
        "exec",
        upstream,
        "node",
        "-e",
        "fetch('http://127.0.0.1:8080/evidence').then(r=>r.text()).then(console.log)",
      );
      return JSON.parse(value);
    };
    expect(await evidence()).toEqual({
      invocations: 3,
      rejectedCredentials: 0,
    });
    const custody = await docker(
      "exec",
      replacement,
      "sh",
      "-c",
      "id -u; stat -c '%a %u' /var/lib/patchbay; find /var/lib/patchbay -maxdepth 1 -type f -exec stat -c '%a %u' {} +",
    );
    expect(custody.split("\n").slice(0, 2)).toEqual(["1000", "700 1000"]);
    expect(
      custody
        .split("\n")
        .slice(2)
        .every((line) => line === "600 1000"),
    ).toBe(true);
    const architecture = await docker(
      "exec",
      replacement,
      "node",
      "-p",
      "JSON.stringify({arch:process.arch,platform:process.platform,node:process.version,abi:process.versions.modules})",
    );
    expect(JSON.parse(architecture)).toMatchObject({
      arch: platform === "linux/arm64" ? "arm64" : "x64",
      platform: "linux",
      node: "v24.21.0",
    });
    console.log(
      JSON.stringify({
        image,
        platform,
        architecture: JSON.parse(architecture),
        installationId: original.installationId,
        connectionId: connection.id,
        toolId: item.toolId,
        container,
        replacement,
        custody: custody.split("\n"),
        upstream: await evidence(),
      }),
    );
    await docker(
      "exec",
      upstream,
      "node",
      "-e",
      "fetch('http://127.0.0.1:8080/hold').then(r=>r.text())",
    );
    const cancellation = new AbortController();
    const held = rpc(
      resource,
      tokens.access_token,
      "patchbay.call",
      {
        connectionId: item.connectionId,
        toolId: item.toolId,
        definitionFingerprint: item.definitionFingerprint,
        arguments: { query: "held" },
      },
      cancellation.signal,
    ).catch(() => null);
    await expect
      .poll(evidence)
      .toEqual({ invocations: 4, rejectedCredentials: 0 });
    const stalled = createConnection(port, "127.0.0.1");
    await once(stalled, "connect");
    stalled.on("error", () => {});
    stalled.write("GET / HTTP/1.1\r\nHost: ");
    const stoppedAt = Date.now();
    await compose(["stop", "patchbay"]);
    expect(Date.now() - stoppedAt).toBeLessThan(9_000);
    stalled.destroy();
    cancellation.abort();
    await held;
    expect(
      await docker("inspect", "--format", "{{.State.ExitCode}}", replacement),
    ).toBe("0");
    const logs = await compose(["logs", "--no-color", "patchbay"]);
    for (const secret of [
      password,
      credential.token,
      "docker-account-secret-canary",
      tokens.access_token,
      tokens.refresh_token,
    ]) {
      expect(logs).not.toContain(secret);
    }
    await compose([
      "up",
      "--detach",
      "--no-build",
      "--pull",
      "never",
      "--wait",
      "--wait-timeout",
      "60",
    ]);
    expect(await status()).toEqual(original);
    await remoteCli([
      "connection",
      "probe",
      "--profile",
      "docker",
      "--id",
      connection.id,
    ]);
    expect(await evidence()).toEqual({
      invocations: 4,
      rejectedCredentials: 0,
    });
  } finally {
    await client?.close();
    await browser.close();
    await proxy.close();
    setDefaultCACertificates(originalTrust);
    await compose(["down", "--remove-orphans"]).catch(() => {});
    for (const suffix of ["competitor", "invalid", "occupied"]) {
      await docker("rm", "--force", "--volumes", `${name}-${suffix}`).catch(
        () => {},
      );
    }
    await docker("rm", "--force", "--volumes", upstream).catch(() => {});
    await docker("network", "rm", network);
    await docker("volume", "rm", volume);
    await rm(temporary, { recursive: true, force: true });
  }
});
