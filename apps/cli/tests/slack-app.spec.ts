import { consumerInstallation } from "./consumer-installation.js";
import { expect, test } from "./installation.js";

test("one installation Slack app supplies new workspace Connections across restart without changing existing app bindings", async ({
  installation,
}) => {
  test.setTimeout(90_000);
  const app = await consumerInstallation(installation);
  let server = app.server;
  async function request(path: string, input?: unknown, method?: string) {
    const response = await fetch(
      `${installation.url}/api/management/v1/${path}`,
      {
        method: method ?? (input === undefined ? "GET" : "POST"),
        headers: app.headers,
        ...(input === undefined ? {} : { body: JSON.stringify(input) }),
      },
    );
    return { status: response.status, body: await response.json() };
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
    expect(
      (
        await request(
          "upstream/oauth/apps/slack",
          { clientId: "stale-app", revision: 1 },
          "PUT",
        )
      ).status,
    ).toBe(409);
    await server.stop();
    server = app.serve();
    await server.ready();
    expect(await request("upstream/oauth/apps/slack")).toEqual({
      status: 200,
      body: { clientId: "789.012", revision: 2 },
    });
    const second = await create("Slack second workspace");
    const staleStart = await request(`connections/${second.id}/oauth/start`, {
      revision: second.revision,
      appRegistrationRevision: 1,
    });
    expect(staleStart.status).toBe(409);
    expect(
      (await request(`connections/${second.id}/oauth`)).body.configured,
    ).toBe(false);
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
      expect(
        (
          await request(
            `connections/${connection.id}`,
            { revision: current.body.revision },
            "DELETE",
          )
        ).status,
      ).toBe(200);
    }
    expect((await request("upstream/oauth/apps/slack")).body.clientId).toBe(
      "789.012",
    );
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
    expect((await fetch(url)).status).toBe(401);
    expect(
      (
        await fetch(url, {
          method: "PUT",
          headers: { ...app.headers, Origin: "https://foreign.example" },
          body: JSON.stringify({ clientId: "foreign", revision: 0 }),
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await fetch(url, {
          method: "PUT",
          headers: app.headers,
          body: JSON.stringify({ clientId: "bad client id", revision: 0 }),
        })
      ).status,
    ).toBe(400);
    const current = await fetch(url, { headers: app.headers });
    expect(await current.json()).toBeNull();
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
    expect(await registration.json()).toEqual({
      clientId: "123.456",
      revision: 1,
    });
  } finally {
    await server.stop();
  }
});
