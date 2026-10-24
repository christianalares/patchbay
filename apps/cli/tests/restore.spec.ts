import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { catalogHarness, definition } from "./catalog.js";
import { controlledClient } from "./consumer-client.js";
import { consumerInstallation, initialize } from "./consumer-installation.js";
import { createInstallation, expect, test } from "./installation.js";
import { browserHeaders, identifier, issue, password } from "./management.js";
import { damageSnapshot, transformArtifact } from "./restore-artifact.js";
import { upstreamFixture } from "./upstream.js";
import { connectUpstream, upstreamOAuthFixture } from "./upstream-oauth.js";

const backupSecret = "restore backup passphrase with exact spaces  ";
const replacement = "New restored Owner password 123!";

async function rpc(
  resource: string,
  token: string,
  name: string,
  args: unknown = {},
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
      id: 1,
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

test("restore publishes fresh Owner authority beside the original and preserves installation identity", async ({
  installation,
}) => {
  const setup = await installation.setupOwner(identifier, password);
  expect(setup.code, setup.stderr).toBe(0);
  const original = installation.serve(["--origin", installation.url]);
  await original.ready();
  const identity = await installation.status();
  await original.stop();
  const archive = join(installation.directory, "backup.pby");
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
      backupSecret,
    )
    .result();
  expect(exported.code, exported.stderr).toBe(0);
  const passwordFile = join(installation.directory, "new-password");
  await writeFile(passwordFile, replacement, { mode: 0o600 });
  const destination = join(installation.directory, "recovered");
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
      backupSecret,
    )
    .result();
  expect(restored.code, restored.stderr).toBe(0);
  const report = JSON.parse(restored.stdout);
  expect(report).toMatchObject({
    installationId: identity.installationId,
    sourceOrigin: installation.url,
    destinationOrigin: installation.url,
  });
  expect(restored.stdout + restored.stderr).not.toContain(password);
  expect(restored.stdout + restored.stderr).not.toContain(replacement);
  const savedReport = await readFile(
    join(destination, "restore-report.json"),
    "utf8",
  );
  expect(JSON.parse(savedReport)).toEqual(report);
  const server = installation.launch([
    "serve",
    "--data-dir",
    destination,
    "--port",
    String(installation.port),
    "--origin",
    installation.url,
  ]);
  await server.ready();
  const restoredStatus = await installation.status();
  expect(restoredStatus).toEqual(identity);
  for (const [supplied, status] of [
    [password, 401],
    [replacement, 200],
  ] as const) {
    const login = await fetch(`${installation.url}/api/auth/sign-in/email`, {
      method: "POST",
      headers: browserHeaders(installation.url),
      body: JSON.stringify({ email: identifier, password: supplied }),
    });
    expect(login.status).toBe(status);
  }
  await server.stop();
  const unchanged = installation.serve(["--origin", installation.url]);
  await unchanged.ready();
  const login = await fetch(`${installation.url}/api/auth/sign-in/email`, {
    method: "POST",
    headers: browserHeaders(installation.url),
    body: JSON.stringify({ email: identifier, password }),
  });
  expect(login.status).toBe(200);
});

for (const originMode of ["same", "changed"] as const) {
  test(`restored OAuth grants and pending callbacks remain inert until fresh independent consent at ${originMode} origin`, async ({
    installation,
  }) => {
    test.setTimeout(120_000);
    const destinationInstallation =
      originMode === "changed" ? await createInstallation() : installation;
    const upstream = await upstreamOAuthFixture();
    upstream.controls.uniqueTokens = true;
    try {
      const app = await consumerInstallation(installation);
      await app.server.stop();
      const original = installation.serve([
        "--origin",
        installation.url,
        "--dev-consumer-oauth",
        "--dev-upstream-oauth",
      ]);
      await original.ready();
      const originalGroup = await app.group("Origin review");
      const privateConnection = await connectUpstream(
        installation,
        app.headers,
        upstream,
        "private",
      );
      let privateRevision = privateConnection.revision;
      const workConnection = await connectUpstream(
        installation,
        app.headers,
        upstream,
        "work",
      );
      let base = `${installation.url}/api/management/v1/connections`;
      const pendingResponse = await fetch(
        `${base}/${privateConnection.id}/oauth/start`,
        {
          method: "POST",
          headers: app.headers,
          body: JSON.stringify({ revision: privateRevision }),
        },
      );
      expect(pendingResponse.status).toBe(200);
      const pending = await pendingResponse.json();
      const oldFlow = pendingResponse.headers
        .getSetCookie()
        .map((value) => value.split(";")[0])
        .join("; ");
      const oldCallback = await upstream.callback(pending.authorizationUrl);
      await original.stop();
      const archive = join(installation.directory, "oauth.pby");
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
          ],
          false,
          backupSecret,
        )
        .result();
      expect(exported.code, exported.stderr).toBe(0);
      upstream.revokeAccount("private");
      upstream.revokeAccount("work");
      const priorTraffic = upstream.traffic.length;
      const passwordFile = join(installation.directory, "replacement");
      await writeFile(passwordFile, replacement, { mode: 0o600 });
      const destination = join(installation.directory, "oauth-copy");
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
            destinationInstallation.url,
            "--backup-secret-stdin",
            "--password-file",
            passwordFile,
            "--yes",
            "--json",
          ],
          false,
          backupSecret,
        )
        .result();
      expect(restored.code, restored.stderr).toBe(0);
      base = `${destinationInstallation.url}/api/management/v1/connections`;
      const report = JSON.parse(restored.stdout);
      expect(report.changedOrigin).toBe(originMode === "changed");
      expect(report.connections[0].oldCallback).toContain(installation.url);
      expect(report.connections[0].newCallback).toContain(
        destinationInstallation.url,
      );
      expect(report.connections).toHaveLength(2);
      expect(report.connections[0].coupling).toMatch(
        /Known same issuer\/app Connections: [a-f0-9-]+/,
      );
      const server = destinationInstallation.launch([
        "serve",
        "--data-dir",
        destination,
        "--port",
        String(destinationInstallation.port),
        "--origin",
        destinationInstallation.url,
        "--dev-consumer-oauth",
        "--dev-upstream-oauth",
      ]);
      await server.ready();
      const discovery = await fetch(
        `${destinationInstallation.url}/.well-known/oauth-authorization-server/oauth`,
      );
      expect(discovery.status).toBe(200);
      const issuerMetadata = await discovery.json();
      expect(issuerMetadata.issuer).toBe(
        `${destinationInstallation.url}/oauth`,
      );
      const resource = await fetch(
        `${destinationInstallation.url}/.well-known/oauth-protected-resource/mcp/${originalGroup.id}`,
      );
      expect(resource.status).toBe(200);
      const resourceMetadata = await resource.json();
      expect(resourceMetadata.resource).toBe(
        `${destinationInstallation.url}/mcp/${originalGroup.id}`,
      );
      expect(resourceMetadata.authorization_servers).toEqual([
        `${destinationInstallation.url}/oauth`,
      ]);
      const login = await fetch(
        `${destinationInstallation.url}/api/auth/sign-in/email`,
        {
          method: "POST",
          headers: browserHeaders(destinationInstallation.url),
          body: JSON.stringify({ email: identifier, password: replacement }),
        },
      );
      expect(login.status).toBe(200);
      const cookie = login.headers
        .getSetCookie()
        .map((value) => value.split(";")[0])
        .join("; ");
      const headers = browserHeaders(destinationInstallation.url, cookie);
      const old = await fetch(
        `${destinationInstallation.url}${oldCallback.pathname}/complete`,
        {
          method: "POST",
          headers: browserHeaders(
            destinationInstallation.url,
            `${cookie}; ${oldFlow}`,
          ),
          body: JSON.stringify({ query: oldCallback.search }),
        },
      );
      expect(old.status).not.toBe(200);
      for (const saved of [privateConnection, workConnection]) {
        const denied = await fetch(`${base}/${saved.id}/probe`, {
          method: "POST",
          headers,
        });
        expect(denied.status).toBe(409);
      }
      expect(upstream.traffic).toHaveLength(priorTraffic);
      expect(upstream.resource.calls).toHaveLength(0);
      const repair = report.connections.find(
        (entry: { id: string }) => entry.id === privateConnection.id,
      );
      const review = await fetch(
        `${destinationInstallation.url}/api/management/v1/restore/connection`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            id: privateConnection.id,
            revision: privateRevision,
            endpoint: repair.endpoint,
            network: repair.network,
            account: repair.account,
            resource: repair.resource,
            oauthSetup: repair.oauthSetup,
            currentPassword: replacement,
            confirm: true,
          }),
        },
      );
      expect(review.status).toBe(200);
      if (originMode === "changed") {
        const oldSetup = await fetch(
          `${base}/${privateConnection.id}/oauth/start`,
          {
            method: "POST",
            headers,
            body: JSON.stringify({ revision: privateRevision }),
          },
        );
        expect(oldSetup.status).not.toBe(200);
        expect(upstream.traffic).toHaveLength(priorTraffic);
        const rebound = await fetch(
          `${base}/${privateConnection.id}/oauth/setup`,
          {
            method: "POST",
            headers,
            body: JSON.stringify({
              revision: privateRevision,
              setup: upstream.setup("private"),
            }),
          },
        );
        expect(rebound.status).toBe(200);
        const reboundSetup = await rebound.json();
        privateRevision = reboundSetup.revision;
      }
      async function consent() {
        const started = await fetch(
          `${base}/${privateConnection.id}/oauth/start`,
          {
            method: "POST",
            headers,
            body: JSON.stringify({ revision: privateRevision }),
          },
        );
        expect(started.status).toBe(200);
        const attempt = await started.json();
        const flow = started.headers
          .getSetCookie()
          .map((value) => value.split(";")[0])
          .join("; ");
        const callback = await upstream.callback(attempt.authorizationUrl);
        const boundHeaders = browserHeaders(
          destinationInstallation.url,
          `${cookie}; ${flow}`,
        );
        const staged = await fetch(
          `${callback.origin}${callback.pathname}/complete`,
          {
            method: "POST",
            headers: boundHeaders,
            body: JSON.stringify({ query: callback.search }),
          },
        );
        return { staged, boundHeaders };
      }
      upstream.controls.tokenMode = "invalid";
      const failed = await consent();
      expect(failed.staged.status).not.toBe(200);
      const noFallback = await fetch(`${base}/${privateConnection.id}/probe`, {
        method: "POST",
        headers,
      });
      expect(noFallback.status).toBe(409);
      upstream.controls.tokenMode = "normal";
      const fresh = await consent();
      expect(fresh.staged.status).toBe(200);
      const staged = await fresh.staged.json();
      const applied = await fetch(
        `${base}/${privateConnection.id}/oauth/confirm`,
        {
          method: "POST",
          headers: fresh.boundHeaders,
          body: JSON.stringify({
            revision: privateRevision,
            attemptId: staged.attemptId,
            confirmUnverifiedAccount: true,
          }),
        },
      );
      expect(applied.status).toBe(200);
      const tested = await fetch(`${base}/${privateConnection.id}/probe`, {
        method: "POST",
        headers,
      });
      expect(tested.status).toBe(200);
      const refreshes = upstream.traffic.filter((call) => {
        return (
          call.path === "/token" &&
          call.body.get("grant_type") === "refresh_token"
        );
      });
      expect(refreshes).toHaveLength(0);
      expect(
        upstream.resource.calls.some((call) => {
          return call.authorization?.includes("access-private");
        }),
      ).toBe(true);
      const workDenied = await fetch(`${base}/${workConnection.id}/probe`, {
        method: "POST",
        headers,
      });
      expect(workDenied.status).toBe(409);
      await server.stop();
    } finally {
      await upstream.close();
      if (destinationInstallation !== installation) {
        await destinationInstallation.dispose();
      }
    }
  });
}

test("old backup and repeated restore invalidate all archived and first-restore authority while fresh repairs survive restart", async ({
  installation,
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const upstream = await upstreamFixture();
  const clients: Awaited<ReturnType<typeof controlledClient>>[] = [];
  const context = await browser.newContext();
  try {
    const app = await consumerInstallation(installation);
    const base = `${installation.url}/api/management/v1`;
    const connections = [];
    for (const name of ["Private", "Work"]) {
      const response = await fetch(`${base}/connections`, {
        method: "POST",
        headers: app.headers,
        body: JSON.stringify({
          name,
          providerName: "Memories",
          endpoint: upstream.endpoint,
          network: "internal",
          allowPlaintextCredentials: true,
          protocolVersion: "2026-07-28",
          credential: { type: "bearer", secret: `${name}-credential-canary` },
        }),
      });
      expect(response.status).toBe(200);
      const createdConnection = await response.json();
      connections.push(createdConnection);
    }
    const work = connections[1];
    const probed = await fetch(`${base}/connections/${work.id}/probe`, {
      method: "POST",
      headers: app.headers,
    });
    expect(probed.status).toBe(200);
    const group = await app.group("Shared Work policy");
    const granted = await fetch(
      `${base}/access-groups/${group.id}/grants/${work.id}`,
      {
        method: "PUT",
        headers: app.headers,
        body: JSON.stringify({ revision: group.revision, mode: "all" }),
      },
    );
    expect(granted.status).toBe(200);
    const removed = await controlledClient(installation.url, "Later revoked");
    clients.push(removed);
    const retained = await controlledClient(
      installation.url,
      "Previously unrevoked",
    );
    clients.push(retained);
    const removedTokens = await removed.enroll(
      page,
      group.resource,
      group.password,
    );
    const consentPage = await context.newPage();
    const retainedTokens = await retained.enroll(
      consentPage,
      group.resource,
      group.password,
    );
    const management = await issue(installation.url, app.cookie);
    const search = await rpc(
      group.resource,
      retainedTokens.access_token,
      "patchbay.search",
      { query: "search" },
    );
    const target = search.result.structuredContent.items[0];
    const args = {
      connectionId: target.connectionId,
      toolId: target.toolId,
      definitionFingerprint: target.definitionFingerprint,
      arguments: { query: "before backup" },
    };
    const originalCall = await rpc(
      group.resource,
      retainedTokens.access_token,
      "patchbay.call",
      args,
    );
    expect(originalCall.result).toBeDefined();
    await app.server.stop();
    const archive = join(installation.directory, "old.pby");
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
        ],
        false,
        backupSecret,
      )
      .result();
    expect(exported.code, exported.stderr).toBe(0);
    const source = app.serve();
    await source.ready();
    const authorizations = await app.authorizations(group.id);
    const revoked = await fetch(
      `${base}/access-groups/${group.id}/authorizations/${authorizations.find((entry) => entry.clientId === removed.id)?.id}`,
      { method: "DELETE", headers: app.headers },
    );
    expect(revoked.status).toBe(200);
    await source.stop();
    const sourcePassword = "Post-backup original Owner password";
    const recovered = await installation
      .launch(
        [
          "owner",
          "recover",
          "--data-dir",
          installation.dataDir,
          "--identifier",
          identifier,
          "--password-stdin",
          "--yes",
          "--json",
        ],
        false,
        sourcePassword,
      )
      .result();
    expect(recovered.code, recovered.stderr).toBe(0);
    const passwordFile = join(installation.directory, "replacement");
    await writeFile(passwordFile, replacement, { mode: 0o600 });
    const destination = join(installation.directory, "first-copy");
    const restoreArgs = [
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
    ];
    const restored = await installation
      .launch(restoreArgs, false, backupSecret)
      .result();
    expect(restored.code, restored.stderr).toBe(0);
    const report = JSON.parse(restored.stdout);
    expect(
      report.connections.map((entry: { id: string }) => entry.id).sort(),
    ).toEqual(connections.map((entry) => entry.id).sort());
    expect(report.resetCounts.client_authorization).toBe(2);
    let server = installation.launch([
      "serve",
      "--data-dir",
      destination,
      "--port",
      String(installation.port),
      "--origin",
      installation.url,
      "--dev-consumer-oauth",
    ]);
    await server.ready();
    for (const token of [
      removedTokens.access_token,
      retainedTokens.access_token,
    ]) {
      const archivedInitialization = await initialize(group.resource, token);
      expect(archivedInitialization.status).toBe(401);
    }
    const archivedRefresh = await retained.refresh(
      retainedTokens.refresh_token,
      group.resource,
    );
    expect(archivedRefresh.status).toBe(401);
    const archivedManagementResponse = await fetch(`${base}/owner`, {
      headers: { Authorization: `Bearer ${management.token}` },
    });
    expect(archivedManagementResponse.status).toBe(401);
    const archivedBrowserResponse = await fetch(`${base}/owner`, {
      headers: app.headers,
    });
    expect(archivedBrowserResponse.status).toBe(401);
    const login = await fetch(`${installation.url}/api/auth/sign-in/email`, {
      method: "POST",
      headers: browserHeaders(installation.url),
      body: JSON.stringify({ email: identifier, password: replacement }),
    });
    expect(login.status).toBe(200);
    const cookie = login.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    const headers = browserHeaders(installation.url, cookie);
    const newManagement = await fetch(`${base}/credentials`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        password: replacement,
        label: "Restored CLI",
        days: 30,
      }),
    });
    expect(newManagement.status).toBe(200);
    const management2 = await newManagement.json();
    const reviewed = await fetch(`${base}/restore/group`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        id: group.id,
        revision: report.groups[0].revision,
        currentPassword: replacement,
        confirm: true,
      }),
    });
    expect(reviewed.status).toBe(200);
    const confirmed = await fetch(`${base}/restore/connection`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        id: work.id,
        revision: work.revision,
        endpoint: upstream.endpoint,
        network: "internal",
        account: "unverified",
        resource: upstream.endpoint,
        currentPassword: replacement,
        confirm: true,
      }),
    });
    expect(confirmed.status).toBe(200);
    const tested = await fetch(`${base}/connections/${work.id}/probe`, {
      method: "POST",
      headers,
    });
    expect(tested.status).toBe(200);
    const reveal = await fetch(
      `${base}/access-groups/${group.id}/enrollment/reveal`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ currentPassword: replacement }),
      },
    );
    expect(reveal.status).toBe(200);
    const enrollment = await reveal.json();
    expect(enrollment.enrollmentPassword).not.toBe(group.password);
    const fresh = await controlledClient(installation.url, "New authority");
    clients.push(fresh);
    const freshTokens = await fresh.enroll(
      page,
      group.resource,
      enrollment.enrollmentPassword,
    );
    const repairedCall = await rpc(
      group.resource,
      freshTokens.access_token,
      "patchbay.call",
      args,
    );
    expect(repairedCall.result).toBeDefined();
    expect(
      upstream.calls
        .filter((call) => call.method === "tools/call")
        .map((call) => call.authorization),
    ).toEqual([
      "Bearer Work-credential-canary",
      "Bearer Work-credential-canary",
    ]);
    await server.stop();
    server = installation.launch([
      "serve",
      "--data-dir",
      destination,
      "--port",
      String(installation.port),
      "--origin",
      installation.url,
      "--dev-consumer-oauth",
    ]);
    await server.ready();
    const restartedInitialization = await initialize(
      group.resource,
      freshTokens.access_token,
    );
    expect(restartedInitialization.status).toBe(200);
    const refreshed = await fresh.refresh(
      freshTokens.refresh_token,
      group.resource,
    );
    expect(refreshed.status).toBe(200);
    const currentTokens = await refreshed.json();
    await server.stop();
    const currentArchive = join(installation.directory, "repaired-current.pby");
    const currentExport = await installation
      .launch(
        [
          "backup",
          "export",
          "--data-dir",
          destination,
          "--output",
          currentArchive,
          "--backup-secret-stdin",
        ],
        false,
        backupSecret,
      )
      .result();
    expect(currentExport.code, currentExport.stderr).toBe(0);
    const damagedHistory = join(installation.directory, "damaged-history.pby");
    await transformArtifact(
      currentArchive,
      damagedHistory,
      backupSecret,
      async ({ components }) => {
        await damageSnapshot(
          components,
          join(installation.directory, "history-artifact-only.sqlite"),
          `UPDATE restore_history SET value = json_set(value, '$.encrypted_password', '["AAAAAAAAAAAAAAAA","YQ","AAAAAAAAAAAAAAAAAAAAAA"]') WHERE category = 'consumer_enrollment'`,
        );
      },
    );
    const nextPassword = "Another current-schema restore password";
    await writeFile(passwordFile, nextPassword);
    const historyFailure = await installation
      .launch(
        [
          "backup",
          "restore",
          "--input",
          damagedHistory,
          "--data-dir",
          join(installation.directory, "invalid-history"),
          "--origin",
          installation.url,
          "--backup-secret-stdin",
          "--password-file",
          passwordFile,
          "--yes",
          "--json",
        ],
        false,
        backupSecret,
      )
      .result();
    expect(JSON.parse(historyFailure.stderr).error.code).toBe("BACKUP_INVALID");
    const currentDestination = join(
      installation.directory,
      "current-schema-copy",
    );
    const currentRestored = await installation
      .launch(
        [
          "backup",
          "restore",
          "--input",
          currentArchive,
          "--data-dir",
          currentDestination,
          "--origin",
          installation.url,
          "--backup-secret-stdin",
          "--password-file",
          passwordFile,
          "--yes",
          "--json",
        ],
        false,
        backupSecret,
      )
      .result();
    expect(currentRestored.code, currentRestored.stderr).toBe(0);
    await writeFile(passwordFile, replacement);
    const second = join(installation.directory, "second-copy");
    restoreArgs[5] = second;
    const repeated = await installation
      .launch(restoreArgs, false, backupSecret)
      .result();
    expect(repeated.code, repeated.stderr).toBe(0);
    const secondServer = installation.launch([
      "serve",
      "--data-dir",
      second,
      "--port",
      String(installation.port),
      "--origin",
      installation.url,
      "--dev-consumer-oauth",
    ]);
    await secondServer.ready();
    const firstRestoreInitialization = await initialize(
      group.resource,
      currentTokens.access_token,
    );
    expect(firstRestoreInitialization.status).toBe(401);
    const firstRestoreRefresh = await fresh.refresh(
      currentTokens.refresh_token,
      group.resource,
    );
    expect(firstRestoreRefresh.status).toBe(401);
    const firstRestoreManagementResponse = await fetch(`${base}/owner`, {
      headers: { Authorization: `Bearer ${management2.token}` },
    });
    expect(firstRestoreManagementResponse.status).toBe(401);
    const firstRestoreBrowserResponse = await fetch(`${base}/owner`, {
      headers,
    });
    expect(firstRestoreBrowserResponse.status).toBe(401);
    await secondServer.stop();
    const currentServer = installation.launch([
      "serve",
      "--data-dir",
      currentDestination,
      "--port",
      String(installation.port),
      "--origin",
      installation.url,
      "--dev-consumer-oauth",
    ]);
    await currentServer.ready();
    const destinationInitialization = await initialize(
      group.resource,
      currentTokens.access_token,
    );
    expect(destinationInitialization.status).toBe(401);
    const currentLogin = await fetch(
      `${installation.url}/api/auth/sign-in/email`,
      {
        method: "POST",
        headers: browserHeaders(installation.url),
        body: JSON.stringify({ email: identifier, password: nextPassword }),
      },
    );
    expect(currentLogin.status).toBe(200);
    await currentServer.stop();
    const original = app.serve();
    await original.ready();
    const originalInitialization = await initialize(
      group.resource,
      retainedTokens.access_token,
    );
    expect(originalInitialization.status).toBe(200);
    const originalPreservedCall = await rpc(
      group.resource,
      retainedTokens.access_token,
      "patchbay.call",
      args,
    );
    expect(originalPreservedCall.result).toBeDefined();
    const originalLogin = await fetch(
      `${installation.url}/api/auth/sign-in/email`,
      {
        method: "POST",
        headers: browserHeaders(installation.url),
        body: JSON.stringify({ email: identifier, password: sourcePassword }),
      },
    );
    expect(originalLogin.status).toBe(200);
    for (const secret of [
      backupSecret,
      "wrong backup secret of enough length",
    ]) {
      const existing = await installation
        .launch(
          [
            "backup",
            "restore",
            "--input",
            archive,
            "--data-dir",
            installation.dataDir,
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
      expect(JSON.parse(existing.stderr).error.code).toBe(
        "RESTORE_DESTINATION_EXISTS",
      );
    }
    const originalFinalCall = await rpc(
      group.resource,
      retainedTokens.access_token,
      "patchbay.call",
      args,
    );
    expect(originalFinalCall.result).toBeDefined();
    await original.stop();
  } finally {
    await context.close();
    for (const client of clients) {
      await client.close();
    }
    await upstream.close();
  }
});

test("restored catalog requires independent trust review higher floors and fresh current-key refresh", async ({
  installation,
}) => {
  test.setTimeout(90_000);
  const app = await catalogHarness(installation);
  try {
    const prior = await app.request();
    await app.server.stop();
    const archive = join(installation.directory, "catalog.pby");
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
        ],
        false,
        backupSecret,
      )
      .result();
    expect(exported.code, exported.stderr).toBe(0);
    const diagnosticDirectory = test.info().outputPath("catalog-backup");
    await mkdir(diagnosticDirectory, { mode: 0o700, recursive: true });
    const archiveBytes = await readFile(archive);
    await writeFile(join(diagnosticDirectory, "backup.pby"), archiveBytes, {
      mode: 0o600,
    });
    const passwordFile = join(installation.directory, "replacement");
    await writeFile(passwordFile, replacement, { mode: 0o600 });
    const destination = join(installation.directory, "catalog-copy");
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
        backupSecret,
      )
      .result();
    expect(restored.code, restored.stderr).toBe(0);
    expect(JSON.parse(restored.stdout).catalog.state).toBe(
      "restored-unverified-current",
    );
    const traffic = app.source.traffic.length;
    const server = installation.launch([
      "serve",
      "--data-dir",
      destination,
      "--port",
      String(installation.port),
      "--origin",
      installation.url,
      "--dev-consumer-oauth",
      "--dev-catalog",
    ]);
    await server.ready();
    const login = await fetch(`${installation.url}/api/auth/sign-in/email`, {
      method: "POST",
      headers: browserHeaders(installation.url),
      body: JSON.stringify({ email: identifier, password: replacement }),
    });
    expect(login.status).toBe(200);
    const cookie = login.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    const headers = browserHeaders(installation.url, cookie);
    const current = await fetch(
      `${installation.url}/api/management/v1/catalog`,
      { headers },
    );
    const catalog = await current.json();
    expect(catalog.source.state).toBe("restored-unverified-current");
    const denied = await fetch(
      `${installation.url}/api/management/v1/catalog/refresh`,
      { method: "POST", headers, body: "{}" },
    );
    expect(denied.status).toBe(503);
    expect(app.source.traffic).toHaveLength(traffic);
    const review = await fetch(
      `${installation.url}/api/management/v1/restore/catalog`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          revision: catalog.source.revision,
          source: app.configuration,
          keyIds: prior.body.source.keyIds,
          currentPassword: replacement,
          acknowledgeUnknownPostBackupRevocations: true,
          minimumSequence: 42,
          providerFloors: { notes: 2 },
        }),
      },
    );
    expect(review.status).toBe(200);
    await installation.advanceClock(61_000);
    const stale = await fetch(
      `${installation.url}/api/management/v1/catalog/refresh`,
      { method: "POST", headers, body: "{}" },
    );
    expect(stale.status).toBe(503);
    const staleCatalogBody = await stale.json();
    expect(staleCatalogBody.error.code).toBe("CATALOG_ROLLBACK");
    await server.stop();
    const reviewedArchive = join(installation.directory, "reviewed-floors.pby");
    const reexported = await installation
      .launch(
        [
          "backup",
          "export",
          "--data-dir",
          destination,
          "--output",
          reviewedArchive,
          "--backup-secret-stdin",
        ],
        false,
        backupSecret,
      )
      .result();
    expect(reexported.code, reexported.stderr).toBe(0);
    const nextPassword = join(installation.directory, "floor-password");
    await writeFile(nextPassword, "Second restored Owner password 123!", {
      mode: 0o600,
    });
    const floorCopy = await installation
      .launch(
        [
          "backup",
          "restore",
          "--input",
          reviewedArchive,
          "--data-dir",
          join(installation.directory, "floor-copy"),
          "--origin",
          installation.url,
          "--backup-secret-stdin",
          "--password-file",
          nextPassword,
          "--yes",
          "--json",
        ],
        false,
        backupSecret,
      )
      .result();
    expect(floorCopy.code, floorCopy.stderr).toBe(0);
    const floorReport = JSON.parse(floorCopy.stdout);
    expect(floorReport.catalog.minimumSequence).toBe(42);
    expect(floorReport.catalog.providerFloors.notes).toBe(2);
    const resumed = installation.launch([
      "serve",
      "--data-dir",
      destination,
      "--port",
      String(installation.port),
      "--origin",
      installation.url,
      "--dev-catalog",
    ]);
    await resumed.ready();
    app.source.snapshot(42, [definition("notes", 2)]);
    app.source.hold();
    await installation.advanceClock(61_000);
    const beforeHeld = app.source.traffic.length;
    const heldRefresh = fetch(
      `${installation.url}/api/management/v1/catalog/refresh`,
      { method: "POST", headers, body: "{}" },
    );
    await expect
      .poll(() => app.source.traffic.length)
      .toBeGreaterThan(beforeHeld);
    const raised = await fetch(
      `${installation.url}/api/management/v1/restore/catalog`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          revision: catalog.source.revision,
          source: app.configuration,
          keyIds: prior.body.source.keyIds,
          currentPassword: replacement,
          acknowledgeUnknownPostBackupRevocations: true,
          minimumSequence: 43,
          providerFloors: { notes: 3 },
        }),
      },
    );
    expect(raised.status).toBe(200);
    app.source.release();
    const overtaken = await heldRefresh;
    expect(overtaken.status).toBe(503);
    const overtakenBody = await overtaken.json();
    expect(overtakenBody.error.code).toBe("CATALOG_ROLLBACK");
    const stillPending = await fetch(
      `${installation.url}/api/management/v1/restore`,
      { headers },
    );
    const pendingReport = await stillPending.json();
    expect(pendingReport.catalog.state).toBe("refresh-required");
    expect(pendingReport.catalog.minimumSequence).toBe(43);
    app.source.snapshot(43, [definition("notes", 3)]);
    await installation.advanceClock(61_000);
    const fresh = await fetch(
      `${installation.url}/api/management/v1/catalog/refresh`,
      { method: "POST", headers, body: "{}" },
    );
    expect(fresh.status).toBe(200);
    const repaired = await fetch(
      `${installation.url}/api/management/v1/restore`,
      { headers },
    );
    const repairedReportBody = await repaired.json();
    expect(repairedReportBody.catalog.state).toBe("repaired");
    await resumed.stop();
  } finally {
    await app.close();
  }
});

test("authenticated backup with corrupt stored credentials is rejected offline before publication", async ({
  installation,
}) => {
  const fixture = await upstreamFixture();
  try {
    const app = await consumerInstallation(installation);
    const created = await fetch(
      `${installation.url}/api/management/v1/connections`,
      {
        method: "POST",
        headers: app.headers,
        body: JSON.stringify({
          name: "Stored credential",
          providerName: "Memories",
          endpoint: fixture.endpoint,
          network: "internal",
          allowPlaintextCredentials: true,
          protocolVersion: "2026-07-28",
          credential: {
            type: "bearer",
            secret: "authenticated-private-canary",
          },
        }),
      },
    );
    expect(created.status).toBe(200);
    await app.server.stop();
    const archive = join(installation.directory, "before-damage.pby");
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
        ],
        false,
        backupSecret,
      )
      .result();
    expect(exported.code, exported.stderr).toBe(0);
    const damaged = join(installation.directory, "corrupt-credential.pby");
    await transformArtifact(
      archive,
      damaged,
      backupSecret,
      async ({ components }) => {
        await damageSnapshot(
          components,
          join(installation.directory, "artifact-only.sqlite"),
          'UPDATE connection SET encrypted_credential = \'["AAAAAAAAAAAAAAAA","YQ==","AAAAAAAAAAAAAAAAAAAAAA=="]\'',
        );
      },
    );
    const passwordFile = join(installation.directory, "replacement");
    await writeFile(passwordFile, replacement, { mode: 0o600 });
    const restored = await installation
      .launch(
        [
          "backup",
          "restore",
          "--input",
          damaged,
          "--data-dir",
          join(installation.directory, "rejected"),
          "--origin",
          installation.url,
          "--backup-secret-stdin",
          "--password-file",
          passwordFile,
          "--yes",
          "--json",
        ],
        false,
        backupSecret,
      )
      .result();
    expect(restored.code).toBe(1);
    expect(JSON.parse(restored.stderr).error.code).toBe("BACKUP_INVALID");
    expect(fixture.calls).toHaveLength(0);
  } finally {
    await fixture.close();
  }
});

test("restored policies and saved static credentials require independent review before provider traffic", async ({
  installation,
}) => {
  test.setTimeout(60_000);
  const fixture = await upstreamFixture();
  try {
    const app = await consumerInstallation(installation);
    const created = await fetch(
      `${installation.url}/api/management/v1/connections`,
      {
        method: "POST",
        headers: app.headers,
        body: JSON.stringify({
          name: "Private",
          providerName: "Memories",
          endpoint: fixture.endpoint,
          network: "internal",
          allowPlaintextCredentials: true,
          protocolVersion: "2026-07-28",
          credential: {
            type: "bearer",
            secret: "private-restored-static-canary",
          },
        }),
      },
    );
    expect(created.status).toBe(200);
    const connection = await created.json();
    const group = await app.group("Review this archived access");
    await app.server.stop();
    const archive = join(installation.directory, "gated.pby");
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
        ],
        false,
        backupSecret,
      )
      .result();
    expect(exported.code, exported.stderr).toBe(0);
    const passwordFile = join(installation.directory, "replacement");
    await writeFile(passwordFile, replacement, { mode: 0o600 });
    const destination = join(installation.directory, "reviewed-copy");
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
        backupSecret,
      )
      .result();
    expect(restored.code, restored.stderr).toBe(0);
    const server = installation.launch([
      "serve",
      "--data-dir",
      destination,
      "--port",
      String(installation.port),
      "--origin",
      installation.url,
      "--dev-consumer-oauth",
    ]);
    await server.ready();
    const login = await fetch(`${installation.url}/api/auth/sign-in/email`, {
      method: "POST",
      headers: browserHeaders(installation.url),
      body: JSON.stringify({ email: identifier, password: replacement }),
    });
    expect(login.status).toBe(200);
    const cookie = login.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    const headers = browserHeaders(installation.url, cookie);
    const probe = await fetch(
      `${installation.url}/api/management/v1/connections/${connection.id}/probe`,
      { method: "POST", headers },
    );
    expect(probe.status).toBe(409);
    expect(fixture.calls).toHaveLength(0);
    const reportResponse = await fetch(
      `${installation.url}/api/management/v1/restore`,
      { headers },
    );
    expect(reportResponse.status).toBe(200);
    const report = await reportResponse.json();
    expect(report.groups).toContainEqual(
      expect.objectContaining({ id: group.id, state: "review-required" }),
    );
    const review = await fetch(
      `${installation.url}/api/management/v1/restore/group`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          id: group.id,
          revision: group.revision,
          currentPassword: replacement,
          confirm: true,
        }),
      },
    );
    expect(review.status).toBe(200);
    const confirm = await fetch(
      `${installation.url}/api/management/v1/restore/connection`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          id: connection.id,
          revision: connection.revision,
          endpoint: fixture.endpoint,
          network: "internal",
          account: "unverified",
          resource: fixture.endpoint,
          currentPassword: replacement,
          confirm: true,
        }),
      },
    );
    expect(confirm.status).toBe(200);
    const tested = await fetch(
      `${installation.url}/api/management/v1/connections/${connection.id}/probe`,
      { method: "POST", headers },
    );
    expect(tested.status).toBe(200);
    expect(fixture.calls.length).toBeGreaterThan(0);
    await server.stop();
  } finally {
    await fixture.close();
  }
});
