import { createDecipheriv, scrypt as derive } from "node:crypto";
import { once } from "node:events";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "./installation.js";

const backupSecret = "backup canary — preserve exact spaces  ";
const password = "Owner password canary 123456!";

// This helper inspects an actual exported envelope. Domain behavior remains at
// the public installation boundary; it does not query private database rows.
async function authenticatedPayload(path: string, secret: string) {
  const bytes = await readFile(path);
  expect(bytes.subarray(0, 8).toString("hex")).toBe("504259424b555000");
  expect(bytes.readUInt16BE(8)).toBe(1);
  expect(bytes.readUInt16BE(10)).toBe(1);
  expect(Number(bytes.readBigUInt64BE(40)) + 64).toBe(bytes.length);
  const key = await new Promise<Buffer>((resolve, reject) => {
    return derive(
      secret,
      bytes.subarray(12, 28),
      32,
      {
        N: 131072,
        r: 8,
        p: 1,
        maxmem: 268435456,
      },
      (error, key) => {
        if (error) {
          reject(error);
        } else {
          resolve(key);
        }
      },
    );
  });
  try {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      key,
      bytes.subarray(28, 40),
      { authTagLength: 16 },
    );
    decipher.setAAD(bytes.subarray(0, 48));
    decipher.setAuthTag(bytes.subarray(-16));
    return Buffer.concat([
      decipher.update(bytes.subarray(48, -16)),
      decipher.final(),
    ]);
  } finally {
    key.fill(0);
  }
}

test("stopped export publishes a private authenticated complete snapshot without exposing secrets", async ({
  installation,
}) => {
  const ownerSetupResult = await installation.setupOwner(
    "backup@example.test",
    password,
  );
  expect(ownerSetupResult.code).toBe(0);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const status = await installation.status();
  await server.stop();
  const output = join(installation.directory, "saved.pby");
  const result = await installation
    .launch(
      [
        "backup",
        "export",
        "--data-dir",
        installation.dataDir,
        "--output",
        output,
        "--backup-secret-stdin",
        "--json",
      ],
      false,
      `${backupSecret}\n`,
    )
    .result();
  expect(result.code, result.stderr).toBe(0);
  expect(result.stdout + result.stderr).not.toContain(password);
  expect(result.stdout + result.stderr).not.toContain(backupSecret);
  const info = await stat(output);
  expect(info.mode & 0o777).toBe(0o600);
  expect(info.nlink).toBe(1);
  const bytes = await readFile(output);
  expect(bytes.includes(Buffer.from(password))).toBe(false);
  expect(bytes.includes(Buffer.from("SQLite format 3"))).toBe(false);
  const payload = await authenticatedPayload(output, backupSecret);
  const manifestLength = payload.readUInt32BE(0);
  const manifest = JSON.parse(
    payload.subarray(4, 4 + manifestLength).toString("utf8"),
  );
  expect(manifest).toMatchObject({
    version: 1,
    installationId: status.installationId,
    createdAt: status.createdAt,
    canonicalOrigin: installation.url,
    restorePolicy: "reauthorize-v1",
  });
  const offset = 4 + manifestLength;
  const fileBytes = await readFile(
    join(installation.dataDir, "installation.key"),
  );
  expect(payload.subarray(offset, offset + 32)).toEqual(fileBytes);
  const marker = JSON.parse(
    payload
      .subarray(
        offset + 32,
        offset + 32 + manifest.components.publication.length,
      )
      .toString("utf8"),
  );
  expect(marker).toMatchObject({
    phase: "published",
    installationId: status.installationId,
  });
  const database = payload.subarray(
    offset + 32 + manifest.components.publication.length,
  );
  expect(database.subarray(0, 16).toString()).toBe("SQLite format 3\u0000");
  await expect(
    authenticatedPayload(output, "wrong unique backup passphrase"),
  ).rejects.toThrow();
  const restarted = installation.serve(["--origin", installation.url]);
  await restarted.ready();
  const installationStatus = await installation.status();
  expect(installationStatus.installationId).toBe(status.installationId);
});

test("online export requires both management authority and current password and streams only ciphertext", async ({
  installation,
}) => {
  const {
    identifier,
    password: ownerPassword,
    login,
    issue,
  } = await import("./management.js");
  const ownerSetupResult = await installation.setupOwner(
    identifier,
    ownerPassword,
  );
  expect(ownerSetupResult.code).toBe(0);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const cookie = await login(installation.url);
  const issued = await issue(installation.url, cookie);
  const endpoint = `${installation.url}/api/management/v1/backup/export`;
  const body = JSON.stringify({ backupSecret, password: ownerPassword });
  const denied = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
  expect(denied.status).toBe(401);
  const headers = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${issued.token}`,
  };
  const wrong = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({ backupSecret, password: "wrong current password" }),
  });
  expect(wrong.status).toBe(401);
  const result = await fetch(endpoint, { method: "POST", headers, body });
  expect(result.status).toBe(200);
  expect(result.headers.get("content-type")).toBe("application/octet-stream");
  const resultBytes = await result.arrayBuffer();
  const bytes = Buffer.from(resultBytes);
  expect(bytes.subarray(0, 8).toString("hex")).toBe("504259424b555000");
  expect(bytes.includes(Buffer.from(ownerPassword))).toBe(false);
  const limited = await fetch(endpoint, { method: "POST", headers, body });
  expect(limited.status).toBe(429);
  const installationStatus = await installation.status();
  expect(installationStatus.ready).toBe(true);
});

test("online CLI writes its own no-clobber artifact using separate private password input", async ({
  installation,
}) => {
  const { writeFile } = await import("node:fs/promises");
  const {
    identifier,
    password: ownerPassword,
    login,
    issue,
  } = await import("./management.js");
  const ownerSetupResult = await installation.setupOwner(
    identifier,
    ownerPassword,
  );
  expect(ownerSetupResult.code).toBe(0);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const ownerCookie = await login(installation.url);
  const issued = await issue(installation.url, ownerCookie);
  const cliDir = join(installation.directory, "management-profile");
  const enrollment = await installation
    .launch(
      [
        "auth",
        "login",
        "--url",
        installation.url,
        "--profile",
        "backup",
        "--cli-dir",
        cliDir,
        "--token-stdin",
        "--json",
      ],
      false,
      issued.token,
    )
    .result();
  expect(enrollment.code, enrollment.stderr).toBe(0);
  const passwordFile = join(installation.directory, "owner-password");
  await writeFile(passwordFile, `${ownerPassword}\r\n`, { mode: 0o600 });
  const output = join(installation.directory, "online.pby");
  const result = await installation
    .launch(
      [
        "backup",
        "export",
        "--profile",
        "backup",
        "--cli-dir",
        cliDir,
        "--output",
        output,
        "--backup-secret-stdin",
        "--password-file",
        passwordFile,
        "--json",
      ],
      false,
      `${backupSecret}\n`,
      {},
    )
    .result();
  expect(result.code, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({
    completed: true,
    formatVersion: 1,
  });
  const original = await readFile(output);
  expect(original.includes(Buffer.from(ownerPassword))).toBe(false);
  const payload = await authenticatedPayload(output, backupSecret);
  expect(payload.includes(Buffer.from("SQLite format 3"))).toBe(true);
  const repeated = await installation
    .launch(
      [
        "backup",
        "export",
        "--profile",
        "backup",
        "--cli-dir",
        cliDir,
        "--output",
        output,
        "--backup-secret-stdin",
        "--password-file",
        passwordFile,
        "--json",
      ],
      false,
      `${backupSecret}\n`,
      {},
    )
    .result();
  expect(repeated.code).toBe(1);
  expect(repeated.stderr).toContain("BACKUP_OUTPUT_EXISTS");
  const outputBytes = await readFile(output);
  expect(outputBytes).toEqual(original);
  expect(
    result.stdout + result.stderr + repeated.stdout + repeated.stderr,
  ).not.toContain(ownerPassword);
});

test("capture fences all new mutations and credential revocation cancels capture then resumes service", async ({
  installation,
}) => {
  const { heldSnapshot } = await import("./backup-resource.js");
  const {
    identifier,
    password: ownerPassword,
    login,
    issue,
  } = await import("./management.js");
  const ownerSetupResult = await installation.setupOwner(
    identifier,
    ownerPassword,
  );
  expect(ownerSetupResult.code).toBe(0);
  const resource = await heldSnapshot(installation);
  const server = installation.launch(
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
    resource.environment,
  );
  await server.ready();
  const cookie = await login(installation.url);
  const issued = await issue(installation.url, cookie);
  const headers = {
    Authorization: `Bearer ${issued.token}`,
    "Content-Type": "application/json",
  };
  const pending = fetch(`${installation.url}/api/management/v1/backup/export`, {
    method: "POST",
    headers,
    body: JSON.stringify({ backupSecret, password: ownerPassword }),
  });
  try {
    await resource.entered();
    await resource.privateStage();
    const session = await fetch(`${installation.url}/api/auth/get-session`, {
      headers: { Cookie: cookie },
    });
    expect(session.status).toBe(200);
    const sessionBody = await session.json();
    expect(sessionBody).toMatchObject({ identifier });
    const installationStatus = await installation.status();
    expect(installationStatus.ready).toBe(true);
    const create = await fetch(
      `${installation.url}/api/management/v1/access-groups`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ name: "must not commit" }),
      },
    );
    expect(create.status).toBe(503);
    const createBody = await create.json();
    expect(createBody.error.code).toBe("BACKUP_BUSY");
    const token = await fetch(`${installation.url}/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body:
        "grant_type=refresh_token&refresh_token=not-a-token&client_id=unknown&resource=" +
        encodeURIComponent(
          `${installation.url}/mcp/00000000-0000-4000-8000-000000000000`,
        ),
    });
    expect(token.status).toBe(503);
    const revoke = await fetch(
      `${installation.url}/api/management/v1/credentials/${issued.credential.id}/revoke`,
      { method: "POST", headers, body: "{}" },
    );
    expect(revoke.status).toBe(200);
    const cancelled = await pending;
    expect(cancelled.status).toBe(503);
    const cancelledBody = await cancelled.json();
    expect(cancelledBody.error.code).toBe("BACKUP_CANCELLED");
    const remainingStages = await resource.leftovers();
    expect(remainingStages).toEqual([]);
    const { browserHeaders } = await import("./management.js");
    const groups = await fetch(
      `${installation.url}/api/management/v1/access-groups`,
      { headers: browserHeaders(installation.url, cookie) },
    );
    expect(groups.status).toBe(200);
    const groupsBody = await groups.json();
    expect(groupsBody).toEqual([]);
    const resumed = await fetch(
      `${installation.url}/api/management/v1/access-groups`,
      {
        method: "POST",
        headers: browserHeaders(installation.url, cookie),
        body: JSON.stringify({ name: "after cancellation" }),
      },
    );
    expect(resumed.status).toBe(200);
  } finally {
    await resource.release();
    await pending.catch(() => {});
  }
});

test("Settings explains encrypted export and its recovery limits with exact online CLI guidance", async ({
  installation,
  page,
}, testInfo) => {
  const {
    identifier,
    password: ownerPassword,
    login,
  } = await import("./management.js");
  const ownerSetupResult = await installation.setupOwner(
    identifier,
    ownerPassword,
  );
  expect(ownerSetupResult.code).toBe(0);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const cookie = await login(installation.url);
  await page.context().addCookies(
    cookie.split("; ").map((part) => {
      const offset = part.indexOf("=");
      return {
        name: part.slice(0, offset),
        value: part.slice(offset + 1),
        url: installation.url,
      };
    }),
  );
  await page.goto(`${installation.url}/settings`);
  await page.getByText("Backup and restore", { exact: true }).click();
  await expect(
    page.getByRole("heading", {
      name: "Encrypted installation backup",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByText("No backup secret reset or escrow", { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByText(
      `patchbay backup export --url ${installation.url} --profile laptop --output NEW_PRIVATE_FILE`,
      { exact: false },
    ),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Every restore requires fresh Owner and consumer authority",
      { exact: false },
    ),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("backup-settings-desktop.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  const evaluateResult = await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );
  expect(evaluateResult).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("backup-settings-mobile.png"),
    fullPage: true,
  });
});

async function toolRpc(
  resource: string,
  token: string,
  name: string,
  args: unknown,
) {
  const response = await fetch(resource, {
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
  return JSON.parse(
    response.headers.get("content-type")?.includes("text/event-stream")
      ? text
          .split("\n")
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5))
          .join("\n")
      : text,
  );
}

test("already handed-off calls finish once and commit bounded Activity after capture while new dispatch is busy", async ({
  installation,
  page,
}) => {
  const { consumerInstallation } = await import("./consumer-installation.js");
  const { controlledClient } = await import("./consumer-client.js");
  const { upstreamFixture } = await import("./upstream.js");
  const { heldSnapshot } = await import("./backup-resource.js");
  const { issue, password: ownerPassword } = await import("./management.js");
  const app = await consumerInstallation(installation);
  const upstream = await upstreamFixture();
  const client = await controlledClient(installation.url);
  const resource = await heldSnapshot(installation);
  try {
    const created = await fetch(
      `${installation.url}/api/management/v1/connections`,
      {
        method: "POST",
        headers: app.headers,
        body: JSON.stringify({
          name: "Work",
          providerName: "Memories",
          endpoint: upstream.endpoint,
          network: "internal",
          allowPlaintextCredentials: true,
          protocolVersion: "2026-07-28",
          credential: { type: "bearer", secret: "work-backup-provider-canary" },
        }),
      },
    );
    expect(created.status).toBe(200);
    const connection = await created.json();
    const group = await app.group("Backup call users");
    const fetchedResponse = await fetch(
      `${installation.url}/api/management/v1/access-groups/${group.id}/grants/${connection.id}`,
      {
        method: "PUT",
        headers: app.headers,
        body: JSON.stringify({ revision: group.revision, mode: "all" }),
      },
    );
    expect(fetchedResponse.status).toBe(200);
    const tokens = await client.enroll(page, group.resource, group.password);
    const searched = await toolRpc(
      group.resource,
      tokens.access_token,
      "patchbay.search",
      { connectionId: connection.id },
    );
    const tool = searched.result.structuredContent.items[0];
    const issued = await issue(installation.url, app.cookie);
    await app.server.stop();
    const server = installation.launch(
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
      resource.environment,
    );
    await server.ready();
    upstream.controls.callMode = "hold";
    let callFinished = false;
    const call = toolRpc(group.resource, tokens.access_token, "patchbay.call", {
      connectionId: tool.connectionId,
      toolId: tool.toolId,
      definitionFingerprint: tool.definitionFingerprint,
      arguments: { query: "private request canary" },
    }).then((result) => {
      callFinished = true;
      return result;
    });
    await expect.poll(() => upstream.sideEffects()).toBe(1);
    const backup = fetch(
      `${installation.url}/api/management/v1/backup/export`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${issued.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ backupSecret, password: ownerPassword }),
      },
    );
    await resource.entered();
    const denied = await toolRpc(
      group.resource,
      tokens.access_token,
      "patchbay.call",
      {
        connectionId: tool.connectionId,
        toolId: tool.toolId,
        definitionFingerprint: tool.definitionFingerprint,
        arguments: { query: "must not dispatch" },
      },
    );
    expect(denied.error.data.code).toBe("BACKUP_BUSY");
    expect(upstream.sideEffects()).toBe(1);
    upstream.release();
    await expect.poll(() => upstream.activeInvocations()).toBe(0);
    expect(callFinished).toBe(false);
    await resource.release();
    const response = await backup;
    expect(response.status).toBe(200);
    const responseBytes = await response.arrayBuffer();
    expect(responseBytes.byteLength).toBeGreaterThan(64);
    const callResponse = await call;
    expect(callResponse.result.content).toEqual([
      { type: "text", text: "Selected account result" },
    ]);
    const history = await fetch(
      `${installation.url}/api/management/v1/activity`,
      { headers: app.headers },
    );
    expect(history.status).toBe(200);
    const historyText = await history.text();
    expect(JSON.parse(historyText).items).toMatchObject([
      { outcome: "success", connectionId: connection.id },
    ]);
    expect(JSON.parse(historyText).items).toHaveLength(1);
    expect(historyText + server.output().stderr).not.toContain(
      "private request canary",
    );
    const remainingStages = await resource.leftovers();
    expect(remainingStages).toEqual([]);
  } finally {
    await resource.release();
    upstream.release();
    await client.close();
    await upstream.close();
  }
});

test("complete stopped bytes retain public two-Connection credentials, groups, policies and revocation history", async ({
  installation,
  page,
}) => {
  const { consumerInstallation } = await import("./consumer-installation.js");
  const { controlledClient } = await import("./consumer-client.js");
  const { upstreamOAuthFixture, connectUpstream } = await import(
    "./upstream-oauth.js"
  );
  const { issue } = await import("./management.js");
  const upstream = await upstreamOAuthFixture();
  const app = await consumerInstallation(installation);
  await app.server.stop();
  const server = installation.serve([
    "--origin",
    installation.url,
    "--dev-consumer-oauth",
    "--dev-upstream-oauth",
  ]);
  await server.ready();
  const client = await controlledClient(installation.url);
  try {
    const work = await connectUpstream(
      installation,
      app.headers,
      upstream,
      "work",
    );
    const privateConnection = await connectUpstream(
      installation,
      app.headers,
      upstream,
      "private",
    );
    const group = await app.group("Snapshot policy");
    const fetchedResponse = await fetch(
      `${installation.url}/api/management/v1/access-groups/${group.id}/grants/${work.id}`,
      {
        method: "PUT",
        headers: app.headers,
        body: JSON.stringify({ revision: group.revision, mode: "all" }),
      },
    );
    expect(fetchedResponse.status).toBe(200);
    const tokens = await client.enroll(page, group.resource, group.password);
    const search = await toolRpc(
      group.resource,
      tokens.access_token,
      "patchbay.search",
      { connectionId: work.id },
    );
    const tool = search.result.structuredContent.items[0];
    const call = await toolRpc(
      group.resource,
      tokens.access_token,
      "patchbay.call",
      {
        connectionId: work.id,
        toolId: tool.toolId,
        definitionFingerprint: tool.definitionFingerprint,
        arguments: { query: "history body excluded" },
      },
    );
    expect(call.result.content).toBeDefined();
    const authorizations = await app.authorizations(group.id);
    expect(authorizations).toHaveLength(1);
    const consumerRevocation = await fetch(
      `${installation.url}/api/management/v1/access-groups/${group.id}/authorizations/${authorizations[0]?.id}`,
      { method: "DELETE", headers: app.headers, body: "{}" },
    );
    expect(consumerRevocation.status).toBe(200);
    const authorizationsResult = await app.authorizations(group.id);
    expect(authorizationsResult[0]?.status).toBe("inactive");
    const credentials = await issue(installation.url, app.cookie);
    const managementRevocation = await fetch(
      `${installation.url}/api/management/v1/credentials/${credentials.credential.id}/revoke`,
      { method: "POST", headers: app.headers, body: "{}" },
    );
    expect(managementRevocation.status).toBe(200);
    const listed = await fetch(
      `${installation.url}/api/management/v1/connections`,
      { headers: app.headers },
    );
    const connections = await listed.json();
    expect(connections).toMatchObject([
      { providerName: "Controlled OAuth" },
      { providerName: "Controlled OAuth" },
    ]);
    expect(
      new Set(connections.map((entry: { id: string }) => entry.id)),
    ).toEqual(new Set([work.id, privateConnection.id]));
    const history = await fetch(
      `${installation.url}/api/management/v1/activity`,
      { headers: app.headers },
    );
    const historyBody = await history.json();
    expect(historyBody.items).toMatchObject([
      { outcome: "success", connectionId: work.id },
    ]);
    const sourceStatus = await installation.status();
    await server.stop();
    const source = await readFile(
      join(installation.dataDir, "patchbay.sqlite"),
    );
    const output = join(installation.directory, "complete-state.pby");
    const result = await installation
      .launch(
        [
          "backup",
          "export",
          "--data-dir",
          installation.dataDir,
          "--output",
          output,
          "--backup-secret-stdin",
          "--json",
        ],
        false,
        backupSecret,
      )
      .result();
    expect(result.code, result.stderr).toBe(0);
    const payload = await authenticatedPayload(output, backupSecret);
    const length = payload.readUInt32BE(0);
    const manifest = JSON.parse(
      payload.subarray(4, 4 + length).toString("utf8"),
    );
    expect(manifest.installationId).toBe(sourceStatus.installationId);
    const snapshot = payload.subarray(
      4 + length + 32 + manifest.components.publication.length,
    );
    // SQLite backup owns the destination change counter, schema cookie and
    // version-valid-for counter (file-format offsets 24, 40, 92). Every other
    // byte, including every complete data/index/freelist page, must match.
    const sourceContent = Buffer.from(source);
    const snapshotContent = Buffer.from(snapshot);
    for (const offset of [24, 40, 92]) {
      sourceContent.fill(0, offset, offset + 4);
      snapshotContent.fill(0, offset, offset + 4);
    }
    expect(snapshotContent).toEqual(sourceContent);
    const fileBytes = await readFile(
      join(installation.dataDir, "installation-state.json"),
    );
    expect(
      payload.subarray(
        4 + length + 32,
        4 + length + 32 + manifest.components.publication.length,
      ),
    ).toEqual(fileBytes);
    const { createHash } = await import("node:crypto");
    expect(manifest.components.database.sha256).toBe(
      createHash("sha256").update(snapshot).digest("hex"),
    );
    expect(
      upstream.traffic.filter((request) => request.path === "/token"),
    ).toHaveLength(2);
    expect(result.stdout + result.stderr).not.toContain("secret-canary");
  } finally {
    await client.close();
    await upstream.close();
  }
});

test("plaintext cleanup failure is reported safely and leaves only private inspectable staging", async ({
  installation,
}) => {
  const { chmod, stat } = await import("node:fs/promises");
  const { heldSnapshot } = await import("./backup-resource.js");
  const {
    identifier,
    password: ownerPassword,
    login,
    issue,
  } = await import("./management.js");
  const ownerSetupResult = await installation.setupOwner(
    identifier,
    ownerPassword,
  );
  expect(ownerSetupResult.code).toBe(0);
  const resource = await heldSnapshot(installation);
  const server = installation.launch(
    [
      "serve",
      "--data-dir",
      installation.dataDir,
      "--port",
      String(installation.port),
      "--origin",
      installation.url,
    ],
    false,
    undefined,
    resource.environment,
  );
  await server.ready();
  const ownerCookie = await login(installation.url);
  const issued = await issue(installation.url, ownerCookie);
  const controller = new AbortController();
  const backup = fetch(`${installation.url}/api/management/v1/backup/export`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${issued.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ backupSecret, password: ownerPassword }),
    signal: controller.signal,
  }).catch(() => null);
  let stage: string | undefined;
  try {
    await resource.entered();
    const privateStageResult = await resource.privateStage();
    stage = privateStageResult;
    await chmod(stage, 0o500);
    controller.abort();
    await backup;
    await expect
      .poll(() => server.output().stderr)
      .toContain("BACKUP_CLEANUP_REQUIRED");
    const stageInfo = await stat(stage);
    expect(stageInfo.mode & 0o077).toBe(0);
    const installationStatus = await installation.status();
    expect(installationStatus.ready).toBe(true);
    expect(server.output().stderr).not.toContain(stage);
    expect(server.output().stderr).not.toContain(backupSecret);
  } finally {
    controller.abort();
    if (stage) {
      await chmod(stage, 0o700);
    }
    await resource.release();
    await backup;
  }
});

test("private secret files, byte bounds, no-clobber paths and stopped ownership reject unsafe export attempts", async ({
  installation,
}) => {
  const { chmod, link, lstat, mkdir, symlink, writeFile } = await import(
    "node:fs/promises"
  );
  const ownerSetupResult = await installation.setupOwner(
    "backup@example.test",
    password,
  );
  expect(ownerSetupResult.code).toBe(0);
  const secretFile = join(installation.directory, "backup-secret");
  await writeFile(secretFile, `${backupSecret}\r\n`, { mode: 0o600 });
  async function local(output: string, flags: string[] = [], input?: string) {
    return installation
      .launch(
        [
          "backup",
          "export",
          "--data-dir",
          installation.dataDir,
          "--origin",
          installation.url,
          "--output",
          output,
          "--json",
          ...flags,
        ],
        false,
        input,
      )
      .result();
  }
  for (const [index, secret] of [
    "short",
    "x".repeat(1025),
    `${"x".repeat(16)}\nembedded`,
    `${"x".repeat(16)}\0`,
  ].entries()) {
    const output = join(installation.directory, `invalid-${index}.pby`);
    const localResult = await local(output, ["--backup-secret-stdin"], secret);
    expect(localResult.code).toBe(1);
    await expect(lstat(output)).rejects.toThrow();
  }
  await writeFile(secretFile, Buffer.from([0xff, 0xfe]));
  const invalidUtf8Export = await local(
    join(installation.directory, "invalid-utf8.pby"),
    ["--backup-secret-file", secretFile],
  );
  expect(invalidUtf8Export.stderr).toContain("INPUT_UNSAFE");
  await writeFile(secretFile, `${backupSecret}\r\n`);
  const linked = join(installation.directory, "linked-secret");
  await link(secretFile, linked);
  const hardlinkSecretExport = await local(
    join(installation.directory, "hardlink-secret.pby"),
    ["--backup-secret-file", linked],
  );
  expect(hardlinkSecretExport.stderr).toContain("INPUT_UNSAFE");
  await import("node:fs/promises").then((fs) => fs.unlink(linked));
  const symbolic = join(installation.directory, "symbolic-secret");
  await symlink(secretFile, symbolic);
  const symlinkSecretExport = await local(
    join(installation.directory, "symlink-secret.pby"),
    ["--backup-secret-file", symbolic],
  );
  expect(symlinkSecretExport.code).toBe(1);
  await chmod(secretFile, 0o644);
  const publicSecretExport = await local(
    join(installation.directory, "public-secret.pby"),
    ["--backup-secret-file", secretFile],
  );
  expect(publicSecretExport.stderr).toContain("INPUT_UNSAFE");
  await chmod(secretFile, 0o600);
  const publicParent = join(installation.directory, "public-parent");
  await mkdir(publicParent, { mode: 0o755 });
  const unsafeParentExport = await local(join(publicParent, "bad.pby"), [
    "--backup-secret-file",
    secretFile,
  ]);
  expect(unsafeParentExport.stderr).toContain("BACKUP_OUTPUT_UNSAFE");
  const preserved = join(installation.directory, "preserved");
  await writeFile(preserved, "previous backup canary", { mode: 0o600 });
  const existingOutputExport = await local(preserved, [
    "--backup-secret-file",
    secretFile,
  ]);
  expect(existingOutputExport.stderr).toContain("BACKUP_OUTPUT_EXISTS");
  const preservedBytes = await readFile(preserved, "utf8");
  expect(preservedBytes).toBe("previous backup canary");
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const lockedExport = await local(
    join(installation.directory, "running.pby"),
    ["--backup-secret-file", secretFile],
  );
  expect(lockedExport.stderr).toContain("INSTALLATION_BUSY");
  const installationStatus = await installation.status();
  expect(installationStatus.ready).toBe(true);
  await server.stop();
  const first = join(installation.directory, "first.pby");
  const firstExport = await local(first, ["--backup-secret-file", secretFile]);
  expect(firstExport.code).toBe(0);
  const second = join(installation.directory, "second.pby");
  const minimumSecretExport = await local(
    second,
    ["--backup-secret-stdin"],
    "🐈🐈🐈🐈",
  );
  expect(minimumSecretExport.code).toBe(0);
  await authenticatedPayload(second, "🐈🐈🐈🐈");
  const firstBytes = await readFile(first);
  const secondBytes = await readFile(second);
  expect(firstBytes.subarray(12, 28)).not.toEqual(secondBytes.subarray(12, 28));
  expect(firstBytes.subarray(28, 40)).not.toEqual(secondBytes.subarray(28, 40));
  const payload = await authenticatedPayload(first, backupSecret);
  expect(payload.subarray(0, 4).readUInt32BE()).toBeGreaterThan(0);
});

test("a parent fsync failure preserves the published backup and reports unconfirmed publication", async ({
  installation,
}) => {
  const { writeFile } = await import("node:fs/promises");
  const ownerSetupResult = await installation.setupOwner(
    "backup@example.test",
    password,
  );
  expect(ownerSetupResult.code).toBe(0);
  const preload = join(installation.directory, "directory-sync-fault.mjs");
  await writeFile(
    preload,
    `import { open } from "node:fs/promises";
const directory = await open(${JSON.stringify(installation.directory)}, "r");
const prototype = Object.getPrototypeOf(directory);
const sync = prototype.sync;
prototype.sync = async function() { if ((await this.stat()).isDirectory()) throw new Error("private fsync failure canary"); return sync.call(this); };
await directory.close();`,
  );
  const output = join(installation.directory, "published.pby");
  const args = [
    "backup",
    "export",
    "--data-dir",
    installation.dataDir,
    "--origin",
    installation.url,
    "--output",
    output,
    "--backup-secret-stdin",
    "--json",
  ];
  const result = await installation
    .launch(args, false, backupSecret, {
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${preload}`,
    })
    .result();
  expect(result.code).toBe(1);
  expect(result.stderr).toContain("BACKUP_PUBLICATION_UNCONFIRMED");
  expect(result.stderr).not.toContain("private fsync failure canary");
  const outputInfo = await stat(output);
  expect(outputInfo.nlink).toBe(1);
  await authenticatedPayload(output, backupSecret);
  const bytes = await readFile(output);
  const retried = await installation.launch(args, false, backupSecret).result();
  expect(retried.stderr).toContain("BACKUP_OUTPUT_EXISTS");
  const outputBytes = await readFile(output);
  expect(outputBytes).toEqual(bytes);
});

for (const drainFailure of [false, true]) {
  test(`entered OAuth rotation ${drainFailure ? "outlives drain without abort or replay" : "commits before the snapshot boundary"}`, async ({
    installation,
  }) => {
    const { consumerInstallation } = await import("./consumer-installation.js");
    const { upstreamOAuthFixture, connectUpstream } = await import(
      "./upstream-oauth.js"
    );
    const { issue, password: ownerPassword } = await import("./management.js");
    const upstream = await upstreamOAuthFixture();
    const app = await consumerInstallation(installation);
    await app.server.stop();
    const server = installation.serve([
      "--origin",
      installation.url,
      "--dev-consumer-oauth",
      "--dev-upstream-oauth",
    ]);
    await server.ready();
    let probe: Promise<Response> | undefined;
    let backup: Promise<Response> | undefined;
    try {
      upstream.controls.expiresIn = 120;
      const connection = await connectUpstream(
        installation,
        app.headers,
        upstream,
        "work",
      );
      const issued = await issue(installation.url, app.cookie);
      await installation.advanceClock(61_000);
      upstream.controls.holdToken = true;
      if (drainFailure) {
        upstream.resource.controls.mode = "hold";
      }
      probe = fetch(
        `${installation.url}/api/management/v1/connections/${connection.id}/probe`,
        { method: "POST", headers: app.headers, body: "{}" },
      );
      await expect
        .poll(() => {
          return upstream.traffic.filter(
            (request) => request.body.get("grant_type") === "refresh_token",
          ).length;
        })
        .toBe(1);
      const headers = {
        Authorization: `Bearer ${issued.token}`,
        "Content-Type": "application/json",
      };
      const started = performance.now();
      backup = fetch(`${installation.url}/api/management/v1/backup/export`, {
        method: "POST",
        headers,
        body: JSON.stringify({ backupSecret, password: ownerPassword }),
      });
      await expect
        .poll(async () => {
          const fetchedResponse = await fetch(
            `${installation.url}/api/management/v1/owner`,
            {
              headers,
            },
          );
          return fetchedResponse.status;
        })
        .toBe(503);
      const installationStatus = await installation.status();
      expect(installationStatus.ready).toBe(true);
      if (drainFailure) {
        // Real elapsed time keeps the subsequent bounded discovery alive beyond
        // this export's ten-second drain, without changing application clocks.
        await expect
          .poll(() => performance.now() - started)
          .toBeGreaterThan(2000);
      }
      upstream.release();
      if (drainFailure) {
        const failed = await backup;
        expect(failed.status).toBe(503);
        const failedBody = await failed.json();
        expect(failedBody.error.code).toBe("BACKUP_DRAIN_TIMEOUT");
        expect(performance.now() - started).toBeLessThan(13_000);
        upstream.resource.controls.mode = "normal";
        upstream.resource.release();
      } else {
        const probeResponse = await probe;
        expect(probeResponse.status).toBe(200);
        const captured = await backup;
        expect(captured.status).toBe(200);
        const capturedBytes = await captured.arrayBuffer();
        expect(capturedBytes.byteLength).toBeGreaterThan(64);
      }
      const completedProbeResponse = await probe;
      expect(completedProbeResponse.status).toBe(200);
      expect(
        upstream.traffic.filter(
          (request) => request.body.get("grant_type") === "refresh_token",
        ),
      ).toHaveLength(1);
      const repeated = await fetch(
        `${installation.url}/api/management/v1/connections/${connection.id}/probe`,
        { method: "POST", headers: app.headers, body: "{}" },
      );
      expect(repeated.status).toBe(200);
      expect(
        upstream.resource.calls.some((request) => {
          return (
            request.authorization === "Bearer access-work-rotated-secret-canary"
          );
        }),
      ).toBe(true);
      expect(
        upstream.traffic.filter(
          (request) => request.body.get("grant_type") === "refresh_token",
        ),
      ).toHaveLength(1);
      const { readdir } = await import("node:fs/promises");
      const directoryEntries = await readdir(installation.dataDir);
      expect(
        directoryEntries.filter((name) => name.startsWith(".backup-")),
      ).toEqual([]);
    } finally {
      upstream.controls.holdToken = false;
      upstream.release();
      upstream.resource.controls.mode = "normal";
      upstream.resource.release();
      await probe?.catch(() => {});
      await backup?.catch(() => {});
      await upstream.close();
    }
  });
}

test("capture deadline closes the actual backup and releases every fence", async ({
  installation,
}) => {
  const { heldSnapshot } = await import("./backup-resource.js");
  const {
    identifier,
    password: ownerPassword,
    login,
    issue,
  } = await import("./management.js");
  const ownerSetupResult = await installation.setupOwner(
    identifier,
    ownerPassword,
  );
  expect(ownerSetupResult.code).toBe(0);
  const resource = await heldSnapshot(installation);
  const server = installation.launch(
    [
      "serve",
      "--data-dir",
      installation.dataDir,
      "--port",
      String(installation.port),
      "--origin",
      installation.url,
    ],
    false,
    undefined,
    resource.environment,
  );
  await server.ready();
  const ownerCookie = await login(installation.url);
  const issued = await issue(installation.url, ownerCookie);
  const headers = {
    Authorization: `Bearer ${issued.token}`,
    "Content-Type": "application/json",
  };
  const started = performance.now();
  const backup = fetch(`${installation.url}/api/management/v1/backup/export`, {
    method: "POST",
    headers,
    body: JSON.stringify({ backupSecret, password: ownerPassword }),
  });
  try {
    await resource.entered();
    const failed = await backup;
    expect(failed.status).toBe(503);
    const failedBody = await failed.json();
    expect(failedBody.error.code).toBe("BACKUP_TIMEOUT");
    expect(performance.now() - started).toBeLessThan(13_000);
    const remainingStages = await resource.leftovers();
    expect(remainingStages).toEqual([]);
    const fetchedResponse = await fetch(
      `${installation.url}/api/management/v1/access-groups`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ name: "after deadline" }),
      },
    );
    expect(fetchedResponse.status).toBe(200);
  } finally {
    await resource.release();
    await backup.catch(() => {});
  }
});

test("catalog refresh drains through its final commit and new source/local changes fail busy", async ({
  installation,
}) => {
  const { catalogHarness, definition } = await import("./catalog.js");
  const { issue, password: ownerPassword } = await import("./management.js");
  const app = await catalogHarness(installation);
  try {
    const issued = await issue(installation.url, app.cookie);
    const current = await app.request();
    const change = {
      revision: current.body.source.revision,
      source: { ...app.configuration, enabled: false },
    };
    const preview = await app.request("/source/preview", change);
    expect(preview.status).toBe(200);
    app.source.snapshot(42, [definition("notes", 2)]);
    app.source.hold();
    const traffic = app.source.traffic.length;
    const refresh = app.refresh();
    await expect.poll(() => app.source.traffic.length).toBe(traffic + 1);
    const headers = {
      Authorization: `Bearer ${issued.token}`,
      "Content-Type": "application/json",
    };
    const backup = fetch(
      `${installation.url}/api/management/v1/backup/export`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ backupSecret, password: ownerPassword }),
      },
    );
    await expect
      .poll(async () => {
        const fetchedResponse = await fetch(
          `${installation.url}/api/management/v1/owner`,
          {
            headers,
          },
        );
        return fetchedResponse.status;
      })
      .toBe(503);
    const requestResult = await app.request(
      "/local/import",
      definition("must-not-appear"),
    );
    expect(requestResult.body.error.code).toBe("BACKUP_BUSY");
    const fencedSourceChange = await app.request("/source", {
      ...change,
      confirmation: preview.body.confirmation,
    });
    expect(fencedSourceChange.body.error.code).toBe("BACKUP_BUSY");
    const installationStatus = await installation.status();
    expect(installationStatus.ready).toBe(true);
    app.source.release();
    const refreshResponse = await refresh;
    expect(refreshResponse.status).toBe(200);
    const response = await backup;
    expect(response.status).toBe(200);
    const responseBytes = await response.arrayBuffer();
    expect(responseBytes.byteLength).toBeGreaterThan(64);
    const after = await app.request();
    expect(after.body.source).toMatchObject({
      sequence: 42,
      configuration: { enabled: true },
    });
    expect(
      after.body.providers.some(
        (provider: { providerId: string }) =>
          provider.providerId === "must-not-appear",
      ),
    ).toBe(false);
    expect(app.source.aborted()).toBe(0);
    const resumedImport = await app.request(
      "/local/import",
      definition("after-backup"),
    );
    expect(resumedImport.status).toBe(200);
  } finally {
    app.source.release();
    await app.close();
  }
});

test("snapshot size checks cover preflight and a terminal transfer growth fault without publishing", async ({
  installation,
}) => {
  const { writeFile } = await import("node:fs/promises");
  const {
    identifier,
    password: ownerPassword,
    login,
    issue,
  } = await import("./management.js");
  const ownerSetupResult = await installation.setupOwner(
    identifier,
    ownerPassword,
  );
  expect(ownerSetupResult.code).toBe(0);
  const { backupDriverEntry } = await import("./backup-resource.js");
  const driver = backupDriverEntry();
  for (const fault of ["source", "terminal", "copy"]) {
    const preload = join(installation.directory, `${fault}-size-fault.mjs`);
    await writeFile(
      preload,
      `import { createRequire } from "node:module";
import { truncateSync, chmodSync } from "node:fs";
const Database = createRequire(import.meta.url)(${JSON.stringify(driver)});
${fault === "copy" ? "const backup = Database.prototype.backup; Database.prototype.backup = function(path, options) { chmodSync(path, 0o400); return backup.call(this, path, options); };" : fault === "source" ? 'const pragma = Database.prototype.pragma; Database.prototype.pragma = function(sql, options) { return sql === "page_count" ? 1024 ** 3 : pragma.call(this, sql, options); };' : "const backup = Database.prototype.backup; Database.prototype.backup = async function(path, options) { const result = await backup.call(this, path, options); truncateSync(path, 1024 ** 3 + 1); return result; };"}`,
    );
    const server = installation.launch(
      [
        "serve",
        "--data-dir",
        installation.dataDir,
        "--port",
        String(installation.port),
        "--origin",
        installation.url,
      ],
      false,
      undefined,
      { NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${preload}` },
    );
    await server.ready();
    const ownerCookie = await login(installation.url);
    const issued = await issue(installation.url, ownerCookie, fault);
    const headers = {
      Authorization: `Bearer ${issued.token}`,
      "Content-Type": "application/json",
    };
    const response = await fetch(
      `${installation.url}/api/management/v1/backup/export`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ backupSecret, password: ownerPassword }),
      },
    );
    expect(response.status).toBe(503);
    const responseBody = await response.json();
    expect(responseBody.error.code).toBe(
      fault === "copy" ? "BACKUP_FAILED" : "BACKUP_TOO_LARGE",
    );
    const fetchedResponse = await fetch(
      `${installation.url}/api/management/v1/access-groups`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ name: fault }),
      },
    );
    expect(fetchedResponse.status).toBe(200);
    const { readdir } = await import("node:fs/promises");
    const directoryEntries = await readdir(installation.dataDir);
    expect(
      directoryEntries.filter((name) => name.startsWith(".backup-")),
    ).toEqual([]);
    await server.stop();
  }
});

for (const phase of ["derive", "capture"]) {
  test(`shutdown cancels ${phase} work and releases actual resources within the installation grace`, async ({
    installation,
  }) => {
    const { access, writeFile } = await import("node:fs/promises");
    const { heldSnapshot } = await import("./backup-resource.js");
    const {
      identifier,
      password: ownerPassword,
      login,
      issue,
    } = await import("./management.js");
    const ownerSetupResult = await installation.setupOwner(
      identifier,
      ownerPassword,
    );
    expect(ownerSetupResult.code).toBe(0);
    const resource = await heldSnapshot(installation);
    const entered = join(installation.directory, "kdf-entered");
    const preload = join(installation.directory, "kdf-resource.mjs");
    await writeFile(
      preload,
      `import crypto from "node:crypto"; import { writeFileSync } from "node:fs"; import { syncBuiltinESMExports } from "node:module";
if (process.send) { const scrypt = crypto.scrypt; crypto.scrypt = (...args) => { writeFileSync(${JSON.stringify(entered)}, String(process.pid)); const callback = args.pop(); return scrypt(...args, (...result) => { setInterval(() => {}, 1000); }); }; syncBuiltinESMExports(); }`,
    );
    const environment =
      phase === "capture"
        ? resource.environment
        : {
            NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${preload}`,
          };
    const server = installation.launch(
      [
        "serve",
        "--data-dir",
        installation.dataDir,
        "--port",
        String(installation.port),
        "--origin",
        installation.url,
      ],
      false,
      undefined,
      environment,
    );
    await server.ready();
    const ownerCookie = await login(installation.url);
    const issued = await issue(installation.url, ownerCookie);
    const backup = fetch(
      `${installation.url}/api/management/v1/backup/export`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${issued.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ backupSecret, password: ownerPassword }),
      },
    ).catch(() => null);
    try {
      if (phase === "capture") {
        await resource.entered();
      } else {
        await expect
          .poll(async () => {
            return access(entered).then(
              () => true,
              () => false,
            );
          })
          .toBe(true);
      }
      const started = performance.now();
      await server.stop();
      expect(performance.now() - started).toBeLessThan(5000);
      await backup;
      if (phase === "derive") {
        const enteredBytes = await readFile(entered, "utf8");
        const child = Number(enteredBytes);
        expect(() => process.kill(child, 0)).toThrow();
      }
      const remainingStages = await resource.leftovers();
      expect(remainingStages).toEqual([]);
      const restarted = installation.serve(["--origin", installation.url]);
      await restarted.ready();
      const installationStatus = await installation.status();
      expect(installationStatus.ready).toBe(true);
      await login(installation.url);
    } finally {
      await resource.release();
      await backup;
    }
  });
}

test("stopped origin metadata comes from a successful listener and explicit legacy/setup-only input", async ({
  installation,
}) => {
  const { createServer } = await import("node:net");
  const ownerSetupResult = await installation.setupOwner(
    "backup@example.test",
    password,
  );
  expect(ownerSetupResult.code).toBe(0);
  const args = [
    "backup",
    "export",
    "--data-dir",
    installation.dataDir,
    "--output",
    join(installation.directory, "origin.pby"),
    "--backup-secret-stdin",
    "--json",
  ];
  const missing = await installation.launch(args, false, backupSecret).result();
  expect(missing.stderr).toContain("BACKUP_ORIGIN_REQUIRED");
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  await server.stop();
  const occupied = createServer();
  occupied.listen(installation.port, "127.0.0.1");
  await once(occupied, "listening");
  try {
    const failed = await installation
      .serve(["--origin", "https://never-listened.example"])
      .result();
    expect(failed.stderr).toContain("LISTEN_FAILED");
  } finally {
    occupied.close();
    await once(occupied, "close");
  }
  const result = await installation.launch(args, false, backupSecret).result();
  expect(result.code, result.stderr).toBe(0);
  const payload = await authenticatedPayload(
    join(installation.directory, "origin.pby"),
    backupSecret,
  );
  const manifest = JSON.parse(
    payload.subarray(4, 4 + payload.readUInt32BE(0)).toString("utf8"),
  );
  expect(manifest.canonicalOrigin).toBe(installation.url);
  for (const flags of [
    ["--url", installation.url],
    ["--password-stdin"],
    ["--backup-secret-file", "irrelevant"],
  ]) {
    const invalid = await installation
      .launch([...args, ...flags], false, backupSecret)
      .result();
    expect(invalid.code).toBe(1);
    expect(invalid.stderr).toContain("INPUT_INVALID");
  }
});

for (const boundary of ["backup", "shutdown"]) {
  const title =
    boundary === "backup"
      ? "a call prepared before closing admission is denied at final handoff while export still succeeds"
      : "shutdown denies an already prepared native handoff with the terminal server category";
  test(title, async ({ installation, page }) => {
    const { consumerInstallation } = await import("./consumer-installation.js");
    const { controlledClient } = await import("./consumer-client.js");
    const { upstreamFixture } = await import("./upstream.js");
    const { issue, password: ownerPassword } = await import("./management.js");
    const app = await consumerInstallation(installation);
    const upstream = await upstreamFixture();
    const client = await controlledClient(installation.url);
    let call: Promise<unknown> | undefined;
    let backup: Promise<Response> | undefined;
    let stopping: ReturnType<typeof app.server.stop> | undefined;
    let server = app.server;
    const { access, writeFile } = await import("node:fs/promises");
    const observed = join(installation.directory, "server-shutdown-observed");
    if (boundary === "shutdown") {
      const preload = join(
        installation.directory,
        "server-signal-observer.mjs",
      );
      await writeFile(
        preload,
        `import { writeFileSync } from "node:fs";
if (process.argv[1]?.endsWith("/runtime/start.js")) process.once("SIGTERM", () => queueMicrotask(() => writeFileSync(${JSON.stringify(observed)}, "observed")));`,
      );
      await app.server.stop();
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
        {
          NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${preload}`,
        },
      );
      await server.ready();
    }
    try {
      const created = await fetch(
        `${installation.url}/api/management/v1/connections`,
        {
          method: "POST",
          headers: app.headers,
          body: JSON.stringify({
            name: "Work",
            providerName: "Memories",
            endpoint: upstream.endpoint,
            network: "internal",
            allowPlaintextCredentials: true,
            protocolVersion: "2026-07-28",
            credential: { type: "none" },
          }),
        },
      );
      const connection = await created.json();
      const group = await app.group("Pending backup call");
      const fetchedResponse = await fetch(
        `${installation.url}/api/management/v1/access-groups/${group.id}/grants/${connection.id}`,
        {
          method: "PUT",
          headers: app.headers,
          body: JSON.stringify({ revision: group.revision, mode: "all" }),
        },
      );
      expect(fetchedResponse.status).toBe(200);
      const tokens = await client.enroll(page, group.resource, group.password);
      const search = await toolRpc(
        group.resource,
        tokens.access_token,
        "patchbay.search",
        { connectionId: connection.id },
      );
      const tool = search.result.structuredContent.items[0];
      const issued = await issue(installation.url, app.cookie);
      upstream.controls.holdList = true;
      const previous = upstream.calls.filter(
        (entry) => entry.method === "tools/list",
      ).length;
      const result = toolRpc(
        group.resource,
        tokens.access_token,
        "patchbay.call",
        {
          connectionId: connection.id,
          toolId: tool.toolId,
          definitionFingerprint: tool.definitionFingerprint,
          arguments: { query: "pending" },
        },
      );
      call = result;
      await expect
        .poll(() => {
          return upstream.calls.filter((entry) => entry.method === "tools/list")
            .length;
        })
        .toBe(previous + 1);
      if (boundary === "backup") {
        const headers = {
          Authorization: `Bearer ${issued.token}`,
          "Content-Type": "application/json",
        };
        backup = fetch(`${installation.url}/api/management/v1/backup/export`, {
          method: "POST",
          headers,
          body: JSON.stringify({ backupSecret, password: ownerPassword }),
        });
        await expect
          .poll(async () => {
            const fetchedResponse = await fetch(
              `${installation.url}/api/management/v1/owner`,
              {
                headers,
              },
            );
            return fetchedResponse.status;
          })
          .toBe(503);
      } else {
        stopping = server.stop();
        await expect
          .poll(async () => {
            return access(observed).then(
              () => true,
              () => false,
            );
          })
          .toBe(true);
      }
      upstream.controls.holdList = false;
      upstream.release();
      const resultResponse = await result;
      expect(resultResponse.error.data.code).toBe(
        boundary === "backup" ? "BACKUP_BUSY" : "SERVER_STOPPING",
      );
      expect(upstream.sideEffects()).toBe(0);
      if (backup) {
        const exported = await backup;
        expect(exported.status).toBe(200);
        const exportedBytes = await exported.arrayBuffer();
        expect(exportedBytes.byteLength).toBeGreaterThan(64);
      }
      await stopping;
    } finally {
      upstream.controls.holdList = false;
      upstream.release();
      await call?.catch(() => {});
      await backup?.catch(() => {});
      await stopping?.catch(() => {});
      await client.close();
      await upstream.close();
    }
  });
}

for (const reason of ["revocation", "shutdown", "deadline"]) {
  test(`a held ciphertext download is cancelled by ${reason} while capture admission has resumed`, async ({
    installation,
  }) => {
    test.setTimeout(reason === "deadline" ? 210_000 : 45_000);
    const { request } = await import("node:http");
    const { readdir } = await import("node:fs/promises");
    const {
      identifier,
      password: ownerPassword,
      login,
      issue,
      browserHeaders,
    } = await import("./management.js");
    const { description } = await import("./openapi.js");
    const ownerSetupResult = await installation.setupOwner(
      identifier,
      ownerPassword,
    );
    expect(ownerSetupResult.code).toBe(0);
    const server = installation.serve(["--origin", installation.url]);
    await server.ready();
    const cookie = await login(installation.url);
    const managementHeaders = browserHeaders(installation.url, cookie);
    // Publicly import retained raw documents; ciphertext cannot compress away
    // their size. No private database rows or fabricated domain state are used.
    for (let index = 0; index < 3; index++) {
      const created = await fetch(
        `${installation.url}/api/management/v1/connections`,
        {
          method: "POST",
          headers: managementHeaders,
          body: JSON.stringify({
            name: `Large ${index}`,
            adapter: "openapi",
            providerName: "Controlled API",
            endpoint: "http://127.0.0.1:9/api",
            network: "internal",
            allowPlaintextCredentials: false,
            protocolVersion: "2026-07-28",
            credential: { type: "none" },
          }),
        },
      );
      expect(created.status).toBe(200);
      const saved = await created.json();
      const document = {
        ...description("http://127.0.0.1:9/api"),
        info: {
          title: "Large API",
          version: "1",
          description: "snapshot-boundary ".repeat(170_000),
        },
      };
      const imported = await fetch(
        `${installation.url}/api/management/v1/connections/${saved.id}/openapi?revision=${saved.revision}`,
        {
          method: "PUT",
          headers: managementHeaders,
          body: JSON.stringify(document),
        },
      );
      const importedText = await imported.text();
      expect(imported.status, importedText).toBe(200);
    }
    const issued = await issue(installation.url, cookie);
    const headers = {
      Authorization: `Bearer ${issued.token}`,
      "Content-Type": "application/json",
    };
    const started = performance.now();
    const requestBody = JSON.stringify({
      backupSecret,
      password: ownerPassword,
    });
    const outgoing = request(
      `${installation.url}/api/management/v1/backup/export`,
      {
        method: "POST",
        headers: {
          ...headers,
          "Content-Length": Buffer.byteLength(requestBody),
        },
      },
    );
    outgoing.on("error", () => {});
    outgoing.end(requestBody);
    const [incoming] = await once(outgoing, "response");
    const response: import("node:http").IncomingMessage = incoming;
    response.on("error", () => {});
    response.pause();
    const closed = new Promise<void>((resolve) =>
      response.once("close", resolve),
    );
    try {
      expect(response.statusCode).toBe(200);
      expect(Number(response.headers["content-length"])).toBeGreaterThan(
        8 * 1024 * 1024,
      );
      const fetchedResponse = await fetch(
        `${installation.url}/api/management/v1/access-groups`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({ name: "During ciphertext transfer" }),
        },
      );
      expect(fetchedResponse.status).toBe(200);
      const installationStatus = await installation.status();
      expect(installationStatus.ready).toBe(true);
      const busy = await fetch(
        `${installation.url}/api/management/v1/backup/export`,
        { method: "POST", headers, body: requestBody },
      );
      const busyBody = await busy.json();
      expect(busyBody.error.code).toBe("BACKUP_BUSY");
      const cancellationStarted = performance.now();
      if (reason === "revocation") {
        const revoked = await fetch(
          `${installation.url}/api/management/v1/credentials/${issued.credential.id}/revoke`,
          { method: "POST", headers: managementHeaders, body: "{}" },
        );
        expect(revoked.status).toBe(200);
      } else if (reason === "shutdown") {
        await server.stop();
      }
      // Resume only after the server closed: buffered ciphertext is not a
      // complete artifact, and the client must observe premature termination.
      if (reason === "deadline") {
        await expect
          .poll(
            async () => {
              const directoryEntries = await readdir(installation.dataDir);
              return directoryEntries.some((name) =>
                name.startsWith(".backup-"),
              );
            },
            { timeout: 185_000, intervals: [500] },
          )
          .toBe(false);
      }
      response.resume();
      await closed;
      expect(response.complete).toBe(false);
      expect(response.readableEnded).toBe(false);
      if (reason === "deadline") {
        expect(performance.now() - started).toBeGreaterThan(175_000);
        expect(performance.now() - started).toBeLessThan(188_000);
      } else {
        expect(performance.now() - cancellationStarted).toBeLessThan(5000);
      }
      const stateEntries = await readdir(installation.dataDir);
      expect(
        stateEntries.filter((name) => name.startsWith(".backup-")),
      ).toEqual([]);
      if (reason === "shutdown") {
        const restarted = installation.serve(["--origin", installation.url]);
        await restarted.ready();
      }
      const resumedStatus = await installation.status();
      expect(resumedStatus.ready).toBe(true);
      const resumedGroupCreation = await fetch(
        `${installation.url}/api/management/v1/access-groups`,
        {
          method: "POST",
          headers: managementHeaders,
          body: JSON.stringify({ name: "After cancelled transfer" }),
        },
      );
      expect(resumedGroupCreation.status).toBe(200);
    } finally {
      response.destroy();
      outgoing.destroy();
    }
  });
}

test("failure to save origin metadata closes the listener and leaves prior recovery metadata intact", async ({
  installation,
}) => {
  const { writeFile } = await import("node:fs/promises");
  const { backupDriverEntry } = await import("./backup-resource.js");
  const ownerSetupResult = await installation.setupOwner(
    "backup@example.test",
    password,
  );
  expect(ownerSetupResult.code).toBe(0);
  const first = installation.serve(["--origin", installation.url]);
  await first.ready();
  await first.stop();
  const preload = join(installation.directory, "origin-storage-fault.mjs");
  // Native resource fault: make the real SQLite connection read-only at this
  // write. Original prepare/run execute and fail; no domain state is fabricated.
  await writeFile(
    preload,
    `import { createRequire } from "node:module";
const Database = createRequire(import.meta.url)(${JSON.stringify(backupDriverEntry())});
const prepare = Database.prototype.prepare;
Database.prototype.prepare = function(sql) { if (/^update /i.test(sql) && sql.includes("recovery_origin")) this.pragma("query_only = ON"); return prepare.call(this, sql); };`,
  );
  const started = performance.now();
  const failed = await installation
    .launch(
      [
        "serve",
        "--data-dir",
        installation.dataDir,
        "--port",
        String(installation.port),
        "--origin",
        "https://failed-origin.example",
      ],
      false,
      undefined,
      { NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${preload}` },
    )
    .result();
  expect(performance.now() - started).toBeLessThan(4000);
  expect(failed.stderr).toContain("STARTUP_FAILED");
  expect(failed.code).toBe(1);
  expect(failed.signal).toBe(null);
  expect(failed.stdout).not.toContain("Serving");
  const output = join(installation.directory, "after-origin-failure.pby");
  const exported = await installation
    .launch(
      [
        "backup",
        "export",
        "--data-dir",
        installation.dataDir,
        "--output",
        output,
        "--backup-secret-stdin",
        "--json",
      ],
      false,
      backupSecret,
    )
    .result();
  expect(exported.code, exported.stderr).toBe(0);
  const payload = await authenticatedPayload(output, backupSecret);
  expect(
    JSON.parse(
      payload.subarray(4, 4 + payload.readUInt32BE(0)).toString("utf8"),
    ).canonicalOrigin,
  ).toBe(installation.url);
  const restarted = installation.serve(["--origin", installation.url]);
  await restarted.ready();
  const installationStatus = await installation.status();
  expect(installationStatus.ready).toBe(true);
});

for (const input of ["file", "stdin"]) {
  test(`backup ${input} secret input preserves its leading UTF-8 BOM bytes`, async ({
    installation,
  }) => {
    const { writeFile } = await import("node:fs/promises");
    const ownerSetupResult = await installation.setupOwner(
      "backup@example.test",
      password,
    );
    expect(ownerSetupResult.code).toBe(0);
    const exactSecret = `\uFEFF${backupSecret}`;
    const secretFile = join(installation.directory, "bom-secret");
    await writeFile(secretFile, `${exactSecret}\r\n`, { mode: 0o600 });
    const output = join(installation.directory, "exact-bom.pby");
    const exported = await installation
      .launch(
        [
          "backup",
          "export",
          "--data-dir",
          installation.dataDir,
          "--origin",
          installation.url,
          "--output",
          output,
          ...(input === "file"
            ? ["--backup-secret-file", secretFile]
            : ["--backup-secret-stdin"]),
          "--json",
        ],
        false,
        input === "stdin" ? `${exactSecret}\n` : undefined,
      )
      .result();
    expect(exported.code, exported.stderr).toBe(0);
    const payload = await authenticatedPayload(output, exactSecret);
    expect(payload.includes(Buffer.from("SQLite format 3"))).toBe(true);
    expect(exported.stdout + exported.stderr).not.toContain(exactSecret);
  });
}

for (const { signal, published } of [
  { signal: "SIGINT", published: false },
  { signal: "SIGTERM", published: false },
  { signal: "SIGTERM", published: true },
] as const) {
  test(`${signal} ${published ? "after linking reports unconfirmed backup publication" : "after ciphertext consumption prevents backup output publication"}`, async ({
    installation,
  }) => {
    const { access, lstat, readdir, unlink, writeFile } = await import(
      "node:fs/promises"
    );
    const ownerSetupResult = await installation.setupOwner(
      "backup@example.test",
      password,
    );
    expect(ownerSetupResult.code).toBe(0);
    const entered = join(installation.directory, "output-sync-entered");
    const hold = join(installation.directory, "hold-output-sync");
    const signalObserved = join(
      installation.directory,
      "output-cancellation-observed",
    );
    const preload = join(installation.directory, "held-output-sync.mjs");
    await writeFile(hold, "hold");
    await writeFile(
      preload,
      `import { open } from "node:fs/promises";
import { existsSync, writeFileSync } from "node:fs";
import { setTimeout } from "node:timers/promises";
process.once(${JSON.stringify(signal)}, () => queueMicrotask(() => writeFileSync(${JSON.stringify(signalObserved)}, "observed")));
const directory = await open(${JSON.stringify(installation.directory)}, "r");
const prototype = Object.getPrototypeOf(directory); const sync = prototype.sync; await directory.close();
prototype.sync = async function() { await sync.call(this); if ((await this.stat()).${published ? "isDirectory" : "isFile"}()) { writeFileSync(${JSON.stringify(entered)}, "entered"); while (existsSync(${JSON.stringify(hold)})) await setTimeout(5); } };`,
    );
    const output = join(
      installation.directory,
      "cancelled-before-publication.pby",
    );
    const command = installation.launch(
      [
        "backup",
        "export",
        "--data-dir",
        installation.dataDir,
        "--origin",
        installation.url,
        "--output",
        output,
        "--backup-secret-stdin",
        "--json",
      ],
      false,
      backupSecret,
      { NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${preload}` },
    );
    try {
      await expect
        .poll(async () => {
          return access(entered).then(
            () => true,
            () => false,
          );
        })
        .toBe(true);
      command.child.kill(signal);
      // Observe the signal event after its synchronous handlers, before
      // allowing the actual filesystem completion to resume publication.
      await expect
        .poll(async () => {
          return access(signalObserved).then(
            () => true,
            () => false,
          );
        })
        .toBe(true);
      await unlink(hold);
      const result = await command.result();
      expect(result.code).toBe(1);
      expect(result.stdout).toBe("");
      if (published) {
        expect(result.stderr).toContain("BACKUP_PUBLICATION_UNCONFIRMED");
        await authenticatedPayload(output, backupSecret);
        const outputInfo = await stat(output);
        expect(outputInfo.nlink).toBe(1);
        const retried = await installation
          .launch(
            [
              "backup",
              "export",
              "--data-dir",
              installation.dataDir,
              "--origin",
              installation.url,
              "--output",
              output,
              "--backup-secret-stdin",
              "--json",
            ],
            false,
            backupSecret,
          )
          .result();
        expect(retried.stderr).toContain("BACKUP_OUTPUT_EXISTS");
      } else {
        await expect(lstat(output)).rejects.toThrow();
      }
      const directoryEntries = await readdir(installation.directory);
      expect(
        directoryEntries.filter((name) => name.startsWith(".patchbay-backup-")),
      ).toEqual([]);
      const stateEntries = await readdir(installation.dataDir);
      expect(
        stateEntries.filter((name) => name.startsWith(".backup-")),
      ).toEqual([]);
      const restarted = installation.serve(["--origin", installation.url]);
      await restarted.ready();
      const installationStatus = await installation.status();
      expect(installationStatus.ready).toBe(true);
    } finally {
      await unlink(hold).catch(() => {});
      await command.stop();
    }
  });
}
