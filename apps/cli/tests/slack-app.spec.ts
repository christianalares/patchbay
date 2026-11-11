import { consumerInstallation } from "./consumer-installation.js";
import { expect, test } from "./installation.js";

function slackAppRequests(
  installation: Parameters<typeof consumerInstallation>[0],
  headers: HeadersInit,
) {
  async function request(path: string, input?: unknown, method?: string) {
    const response = await fetch(
      `${installation.url}/api/management/v1/${path}`,
      {
        method: method ?? (input === undefined ? "GET" : "POST"),
        headers,
        ...(input === undefined ? {} : { body: JSON.stringify(input) }),
      },
    );
    const body = await response.json();
    return { status: response.status, body };
  }
  async function create(name: string) {
    const catalog = await request("catalog");
    const provider = catalog.body.providers.find(
      (p: { providerId: string }) => p.providerId === "slack",
    );
    const input = {
      origin: "bundled",
      providerId: "slack",
      revision: provider.revision,
      digest: provider.digest,
      setupId: "web-api",
      name,
      account: "Intended Slack member",
      resource: "Intended workspace",
      network: "public",
      allowPlaintextCredentials: false,
      acknowledgeStale: false,
    };
    const preview = await request("catalog/create/preview", input);
    const created = await request("catalog/create", {
      ...input,
      confirmation: preview.body.confirmation,
    });
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    return created.body;
  }
  return { request, create };
}

test("one installation Slack app supplies new workspace Connections across restart without changing existing app bindings", async ({
  installation,
}) => {
  test.setTimeout(90_000);
  const app = await consumerInstallation(installation);
  let server = app.server;
  const { request, create } = slackAppRequests(installation, app.headers);
  try {
    const initial = await request("upstream/oauth/apps/slack");
    expect(initial).toEqual({ status: 200, body: null });
    const saved = await request(
      "upstream/oauth/apps/slack",
      { clientId: "123.456", revision: 0 },
      "PUT",
    );
    expect(saved).toEqual({
      status: 200,
      body: { clientId: "123.456", revision: 1 },
    });
    const first = await create("Slack first workspace");
    const firstStatus = await request(`connections/${first.id}/oauth`);
    expect(firstStatus.body.appRegistration).toEqual(saved.body);
    const firstStart = await request(`connections/${first.id}/oauth/start`, {
      revision: first.revision,
      appRegistrationRevision: 1,
    });
    expect(firstStart.status, JSON.stringify(firstStart.body)).toBe(200);
    expect(
      new URL(firstStart.body.authorizationUrl).searchParams.get("client_id"),
    ).toBe("123.456");
    const replacement = await request(
      "upstream/oauth/apps/slack",
      { clientId: "789.012", revision: 1 },
      "PUT",
    );
    expect(replacement.status).toBe(200);
    const pinned = await request(`connections/${first.id}/oauth`);
    expect(pinned.body.clientId).toBe("123.456");
    const staleWrite = await request(
      "upstream/oauth/apps/slack",
      { clientId: "stale-app", revision: 1 },
      "PUT",
    );
    expect(staleWrite.status).toBe(409);
    await server.stop();
    server = app.serve();
    await server.ready();
    const afterRestart = await request("upstream/oauth/apps/slack");
    expect(afterRestart).toEqual({
      status: 200,
      body: { clientId: "789.012", revision: 2 },
    });
    const second = await create("Slack second workspace");
    const staleStart = await request(`connections/${second.id}/oauth/start`, {
      revision: second.revision,
      appRegistrationRevision: 1,
    });
    expect(staleStart.status).toBe(409);
    const rejectedStatus = await request(`connections/${second.id}/oauth`);
    expect(rejectedStatus.body.configured).toBe(false);
    const secondStart = await request(`connections/${second.id}/oauth/start`, {
      revision: second.revision,
      appRegistrationRevision: 2,
    });
    expect(secondStart.status, JSON.stringify(secondStart.body)).toBe(200);
    expect(
      new URL(secondStart.body.authorizationUrl).searchParams.get("client_id"),
    ).toBe("789.012");
    for (const connection of [first, second]) {
      const current = await request(`connections/${connection.id}`);
      const removed = await request(
        `connections/${connection.id}`,
        { revision: current.body.revision },
        "DELETE",
      );
      expect(removed.status).toBe(200);
    }
    const afterRemoval = await request("upstream/oauth/apps/slack");
    expect(afterRemoval.body.clientId).toBe("789.012");
  } finally {
    await server.stop();
  }
});

test("Slack app registration rejects unauthenticated, cross-origin, invalid and stale writes", async ({
  installation,
}) => {
  const app = await consumerInstallation(installation);
  const url = `${installation.url}/api/management/v1/upstream/oauth/apps/slack`;
  try {
    const anonymous = await fetch(url);
    expect(anonymous.status).toBe(401);
    const foreign = await fetch(url, {
      method: "PUT",
      headers: { ...app.headers, Origin: "https://foreign.example" },
      body: JSON.stringify({ clientId: "foreign", revision: 0 }),
    });
    expect(foreign.status).toBe(403);
    const invalid = await fetch(url, {
      method: "PUT",
      headers: app.headers,
      body: JSON.stringify({ clientId: "bad client id", revision: 0 }),
    });
    expect(invalid.status).toBe(400);
    const current = await fetch(url, { headers: app.headers });
    const registration = await current.json();
    expect(registration).toBeNull();
  } finally {
    await app.server.stop();
  }
});

test("Slack app registration survives encrypted backup and fresh Owner restore", async ({
  installation,
}) => {
  test.setTimeout(90_000);
  const { writeFile } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { browserHeaders, identifier } = await import("./management.js");
  const app = await consumerInstallation(installation);
  let server = app.server;
  const secret = "Slack app backup fixture passphrase";
  const newPassword = "Restored Slack fixture Owner password!";
  try {
    const saved = await fetch(
      `${installation.url}/api/management/v1/upstream/oauth/apps/slack`,
      {
        method: "PUT",
        headers: app.headers,
        body: JSON.stringify({ clientId: "123.456", revision: 0 }),
      },
    );
    expect(saved.status).toBe(200);
    await server.stop();
    const archive = join(installation.directory, "slack-app.pby");
    const exported = await installation
      .launch(
        [
          "backup",
          "export",
          "--data-dir",
          installation.dataDir,
          "--output",
          archive,
          "--backup-secret-stdin",
          "--json",
        ],
        false,
        secret,
      )
      .result();
    expect(exported.code, exported.stderr).toBe(0);
    const passwordFile = join(installation.directory, "restored-password");
    await writeFile(passwordFile, newPassword, { mode: 0o600 });
    const destination = join(installation.directory, "restored");
    const restored = await installation
      .launch(
        [
          "backup",
          "restore",
          "--input",
          archive,
          "--data-dir",
          destination,
          "--origin",
          installation.url,
          "--backup-secret-stdin",
          "--password-file",
          passwordFile,
          "--yes",
          "--json",
        ],
        false,
        secret,
      )
      .result();
    expect(restored.code, restored.stderr).toBe(0);
    server = installation.launch([
      "serve",
      "--data-dir",
      destination,
      "--port",
      String(installation.port),
      "--origin",
      installation.url,
    ]);
    await server.ready();
    const login = await fetch(`${installation.url}/api/auth/sign-in/email`, {
      method: "POST",
      headers: browserHeaders(installation.url),
      body: JSON.stringify({ email: identifier, password: newPassword }),
    });
    expect(login.status).toBe(200);
    const cookie = login.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    const registration = await fetch(
      `${installation.url}/api/management/v1/upstream/oauth/apps/slack`,
      { headers: browserHeaders(installation.url, cookie) },
    );
    expect(registration.status).toBe(200);
    const restoredRegistration = await registration.json();
    expect(restoredRegistration).toEqual({
      clientId: "123.456",
      revision: 1,
    });
  } finally {
    await server.stop();
  }
});

test("a Slack app change during authorization preparation prevents a stale new binding", async ({
  installation,
}) => {
  test.setTimeout(60_000);
  const { existsSync } = await import("node:fs");
  const { writeFile } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const app = await consumerInstallation(installation);
  let server = app.server;
  const { request, create } = slackAppRequests(installation, app.headers);
  const entered = join(installation.directory, "dns-entered");
  const released = join(installation.directory, "dns-released");
  const preload = join(installation.directory, "dns-gate.mjs");
  try {
    const registered = await request(
      "upstream/oauth/apps/slack",
      { clientId: "123.456", revision: 0 },
      "PUT",
    );
    expect(registered.status).toBe(200);
    const connection = await create("Held Slack workspace");
    await server.stop();
    await writeFile(
      preload,
      `import dns from "node:dns/promises";
import { existsSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { setTimeout } from "node:timers/promises";
const original = dns.lookup;
dns.lookup = async (hostname, options) => {
  if (hostname === "slack.com" && !existsSync(${JSON.stringify(released)})) {
    writeFileSync(${JSON.stringify(entered)}, "entered");
    while (!existsSync(${JSON.stringify(released)})) { await setTimeout(10); }
  }
  return original(hostname, options);
};
syncBuiltinESMExports();`,
    );
    server = installation.launch(
      [
        "serve",
        "--data-dir",
        installation.dataDir,
        "--port",
        String(installation.port),
        "--origin",
        installation.url,
        "--dev-consumer-oauth",
      ],
      false,
      undefined,
      { NODE_OPTIONS: `--import ${preload}` },
    );
    await server.ready();
    const pending = request(`connections/${connection.id}/oauth/start`, {
      revision: connection.revision,
      appRegistrationRevision: 1,
    });
    await expect.poll(() => existsSync(entered)).toBe(true);
    const changed = await request(
      "upstream/oauth/apps/slack",
      { clientId: "789.012", revision: 1 },
      "PUT",
    );
    expect(changed.status).toBe(200);
    await writeFile(released, "release");
    const result = await pending;
    expect(result.status, JSON.stringify(result.body)).toBe(409);
    const current = await request(`connections/${connection.id}/oauth`);
    expect(current.body.configured).toBe(false);
  } finally {
    await writeFile(released, "release");
    await server.stop();
  }
});
