import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { restoreReportSchema } from "@patchbay/contracts";
import type { Page } from "@playwright/test";
import Database from "better-sqlite3";
import {
  botInstallation,
  createBot,
  createSharedWorkspace,
  setBotGrant,
} from "./bot-installation.js";
import { friend, operator } from "./github-fixture.js";
import { type createInstallation, expect, test } from "./installation.js";
import { damageSnapshot, transformArtifact } from "./restore-artifact.js";
import { restoreBackupSecret } from "./restore-fixture.js";
import { upstreamOAuthFixture } from "./upstream-oauth.js";

function backupCommands(
  installation: Awaited<ReturnType<typeof createInstallation>>,
) {
  const launch = (args: string[], input?: string) =>
    installation.launch(args, false, input).result();
  return {
    export: (dataDir: string, file: string) =>
      launch(
        [
          "backup",
          "export",
          "--data-dir",
          dataDir,
          "--output",
          file,
          "--backup-secret-stdin",
        ],
        restoreBackupSecret,
      ),
    restore: (dataDir: string, file: string) =>
      launch(
        [
          "backup",
          "restore",
          "--input",
          file,
          "--data-dir",
          dataDir,
          "--origin",
          installation.url,
          "--backup-secret-stdin",
          "--yes",
          "--json",
        ],
        restoreBackupSecret,
      ),
    review: (dataDir: string, workspace: string, digest?: string) =>
      launch([
        "backup",
        "review-workspace",
        "--data-dir",
        dataDir,
        "--workspace",
        workspace.split("/").at(-1) ?? "",
        "--json",
        ...(digest ? ["--acknowledge", digest] : []),
      ]),
  };
}

function privateReport(dataDir: string) {
  const database = new Database(join(dataDir, "patchbay.sqlite"), {
    readonly: true,
  });
  try {
    const state = database
      .prepare("SELECT value FROM restore_state")
      .pluck()
      .get();
    // This comparison reads only the stopped fixture's private durable files.
    const otherTables = database
      .prepare(
        "SELECT name FROM sqlite_schema WHERE type = 'table' AND name != 'restore_state' ORDER BY name",
      )
      .pluck()
      .all() as string[];
    const unchanged = createHash("sha256");
    for (const table of otherTables) {
      unchanged.update(
        JSON.stringify(
          database.prepare(`SELECT * FROM "${table}" ORDER BY rowid`).all(),
        ),
      );
    }
    return {
      policy: restoreReportSchema.parse(JSON.parse(String(state))),
      otherState: unchanged.digest("hex"),
      marker: readFile(join(dataDir, "installation-state.json")),
    };
  } finally {
    database.close();
  }
}

async function databaseDigest(path: string) {
  return createHash("sha256")
    .update(await readFile(path))
    .digest("hex");
}

async function signIn(page: Page, url: string, email: string) {
  await page.goto(`${url}/login`);
  await page.getByRole("button", { name: "Sign in with GitHub" }).click();
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  return new URL(page.url()).pathname;
}

async function archivedBinding(page: Page, url: string) {
  const reply = page.waitForResponse(
    async (response) =>
      response.url().includes("/_serverFn/") &&
      response.ok() &&
      (await response.text()).includes("bindingDigest"),
  );
  await page.goto(url);
  const response = await reply;
  const {
    cookie: _cookie,
    authorization: _auth,
    ...headers
  } = await response.request().allHeaders();
  return { url: response.url(), body: await response.text(), headers };
}

test("Workspace recovery shows scoped archived provider and Personal Bot evidence", async ({
  installation,
  browser,
  page,
}) => {
  test.setTimeout(90_000);
  const delegated = await upstreamOAuthFixture(true, "https://mcp.notion.com");
  delegated.controls.resource = `${delegated.origin}/mcp`;
  delegated.controls.tokenShape = "slack-rfc";
  const app = await botInstallation(installation, delegated);
  const memberContext = await browser.newContext();
  const member = await memberContext.newPage();
  const commands = backupCommands(installation);
  const { url } = installation;
  const headers = { Origin: url, "X-Patchbay-Request": "1" };
  async function createWorkspace(name: string) {
    const response = await page.request.post(`${url}/api/workspaces`, {
      headers,
      data: { name },
    });
    expect(response.status(), await response.text()).toBe(201);
    return `/workspaces/${(await response.json()).id}`;
  }
  async function connect(
    actor: Page,
    ws: string,
    name: string,
    subject = "",
    team = "",
  ) {
    const created = await actor.request.post(`${url}/api${ws}/connections`, {
      headers,
      data: {
        name,
        providerName: "Controlled OAuth",
        endpoint: `${delegated.origin}/mcp`,
        network: "public",
        allowPlaintextCredentials: false,
        protocolVersion: "2026-07-28",
        credential: { type: "oauth" },
      },
    });
    expect(created.status(), await created.text()).toBe(201);
    const { id, revision } = await created.json();
    const endpoint = (path: string) => ({
      url: delegated.origin + path,
      network: "public",
    });
    const oauth = `${url}/api${ws}/connections/${id}/oauth`;
    const configured = await actor.request.post(`${oauth}/setup`, {
      headers,
      data: {
        revision,
        setup: {
          ...delegated.setup(),
          metadataEndpoint: endpoint("/.well-known/oauth-authorization-server"),
          resourceMetadataEndpoint: endpoint(
            "/.well-known/oauth-protected-resource/mcp",
          ),
          authorizationEndpoint: endpoint("/authorize"),
          tokenEndpoint: endpoint("/token"),
          tokenResponseProfile: "slack-user-rfc",
        },
      },
    });
    expect(configured.status(), await configured.text()).toBe(200);
    const current = await configured.json();
    const started = await actor.request.post(`${oauth}/start`, {
      headers,
      data: { revision: current.revision },
    });
    expect(started.status(), await started.text()).toBe(200);
    const { authorizationUrl, attemptId } = await started.json();
    delegated.controls.slackUserId = subject;
    delegated.controls.slackTeamId = team;
    const callback = await delegated.callback(authorizationUrl);
    const completed = await actor.request.post(
      `${url}${callback.pathname}/complete`,
      {
        headers,
        data: { query: callback.search },
      },
    );
    expect(completed.status(), await completed.text()).toBe(200);
    const applied = await actor.request.post(`${oauth}/confirm`, {
      headers,
      data: {
        revision: current.revision,
        attemptId,
        confirmUnverifiedAccount: true,
      },
    });
    expect(applied.status(), await applied.text()).toBe(200);
    return String(id);
  }
  try {
    const ownerHome = await app.claim(page);
    const studio = await createSharedWorkspace(page, "Review Studio");
    const foreign = await createWorkspace("Foreign Workspace");
    await app.invite(page, member, studio, friend, "Workspace Admin");
    const sameApp = await connect(
      member,
      studio,
      "Authorized Connection",
      "ULOCAL123",
      "TLOCAL123",
    );
    const hidden = await connect(
      page,
      foreign,
      "Foreign Connection",
      "UFOREIGN123",
      "TFOREIGN123",
    );
    const scoped = await app.connect(
      member,
      studio,
      "Scoped provider",
      "https://team.example.test/mcp",
    );
    const addedScope = await member.request.post(
      `${url}/api${studio}/connections/${scoped}/scopes`,
      {
        headers,
        data: {
          revision: 1,
          label: "Secondary",
          sourceIdentity: "Same provider",
          confirmSameSource: true,
          credential: {
            type: "bearer",
            secret: "scope-secret-canary",
            teamControl: { resource: "team-scope-archived", independent: true },
          },
        },
      },
    );
    expect(addedScope.status(), await addedScope.text()).toBe(200);
    const scopeId = (await addedScope.json()).credentialScopes[0].id;
    const possibleMemberHome = await member
      .getByRole("link", { name: "Personal Workspace (Personal)" })
      .getAttribute("href");
    expect(possibleMemberHome).toMatch(/^\/workspaces\//);
    const memberHome = possibleMemberHome ?? "";
    const personal = await connect(member, memberHome, "No subject");
    await member.goto(url + memberHome);
    await createBot(member, "Archived bot");
    const privateDetail = `${url}${memberHome}/connections/${personal}`;
    await member.goto(`${privateDetail}/access`);
    await setBotGrant(member, "Archived bot", "All tools");
    await app.stop();

    const archive = join(installation.directory, "scoped.pby");
    const restored = join(installation.directory, "scope-restored");
    const exported = await commands.export(installation.dataDir, archive);
    expect(exported.code, exported.stderr).toBe(0);
    const copied = await commands.restore(restored, archive);
    expect(copied.code, copied.stderr).toBe(0);
    const report = restoreReportSchema.parse(JSON.parse(copied.stdout));
    const privateEntry = report.connections.find(({ id }) => id === sameApp);
    expect(privateEntry?.coupling).toContain(hidden);
    for (const ws of [studio, foreign]) {
      const preview = await commands.review(restored, ws);
      expect(preview.code, preview.stderr).toBe(0);
      const approved = await commands.review(
        restored,
        ws,
        JSON.parse(preview.stdout).acknowledgmentDigest,
      );
      expect(approved.code, approved.stderr).toBe(0);
    }
    const server = app.launchRestored(restored);
    await server.ready();
    app.github.select(operator);
    expect(await signIn(page, url, operator.email)).toBe(ownerHome);
    const foreignBinding = await archivedBinding(
      page,
      `${url}${foreign}/connections/${hidden}`,
    );
    app.github.select(friend);
    expect(await signIn(member, url, friend.email)).toBe(memberHome);
    const reviewed = await archivedBinding(
      member,
      `${url}${studio}/connections/${sameApp}`,
    );
    const view = member.getByRole("region", { name: "Connection recovery" });
    for (const restricted of [
      hidden,
      foreign.split("/").at(-1) ?? "",
      "Foreign Connection",
      "UFOREIGN123",
      "TFOREIGN123",
    ]) {
      expect.soft(reviewed.body).not.toContain(restricted);
      await expect(view).not.toContainText(restricted);
    }
    for (const own of ["ULOCAL123", "TLOCAL123"]) {
      expect.soft(reviewed.body).toContain(own);
      await expect.soft(view).toContainText(own, { timeout: 1000 });
    }
    const denied = await member.request.get(foreignBinding.url, {
      headers: foreignBinding.headers,
    });
    const deniedBody = await denied.text();
    expect(
      denied.status() === 403 || deniedBody.includes("WORKSPACE_UNAVAILABLE"),
    ).toBe(true);
    expect(deniedBody).not.toContain("UFOREIGN123");
    const hiddenConnection = await member.request.get(
      `${url}/api${foreign}/connections/${hidden}`,
    );
    expect(hiddenConnection.ok()).toBe(false);
    const secondary = await archivedBinding(
      member,
      `${url}${studio}/connections/${scoped}`,
    );
    expect.soft(secondary.body).toContain(scopeId);
    expect.soft(secondary.body).toContain("team-scope-archived");
    expect(secondary.body).not.toContain("scope-secret-canary");
    await expect
      .soft(view)
      .toContainText("Secondary provider identity", { timeout: 1000 });

    const before = await archivedBinding(member, privateDetail);
    expect(before.body).not.toContain("ULOCAL123");
    await expect
      .soft(view)
      .toContainText("Provider subject unavailable", { timeout: 1000 });
    await member.goto(`${privateDetail}/access`);
    await setBotGrant(member, "Archived bot", "Read-only");
    const after = await archivedBinding(member, privateDetail);
    expect.soft(after.body).toBe(before.body);
    await view.getByText("Archived Personal Bot grants").click();
    await expect.soft(view).toContainText('"mode": "all"', { timeout: 1000 });
    await expect
      .soft(view)
      .not.toContainText('"mode": "read-only"', { timeout: 1000 });
    await view
      .getByRole("button", { name: "Confirm archived binding" })
      .click();
    await expect(view).toHaveCount(0);
    await member.goto(`${privateDetail}/access`);
    await expect(
      member.getByRole("row", { name: /Archived bot/ }),
    ).toContainText("Read-only");
    await server.stop();
  } finally {
    await memberContext.close();
    await app.close();
    await delegated.close();
  }
});

for (const inventory of [1, 3000]) {
  test(`stopped Workspace policy review preserves unrelated state with ${inventory} observed tools`, async ({
    installation,
    page,
  }) => {
    test.setTimeout(90_000);
    const app = await botInstallation(installation);
    const commands = backupCommands(installation);
    try {
      await app.claim(page);
      const studio = await createSharedWorkspace(page, "Large Studio");
      const other = await page.request.post(
        `${installation.url}/api/workspaces`,
        {
          headers: { Origin: installation.url, "X-Patchbay-Request": "1" },
          data: { name: "Separate Studio" },
        },
      );
      expect(other.status(), await other.text()).toBe(201);
      const otherId = (await other.json()).id;
      const connectionId = await app.connect(
        page,
        studio,
        "Large inventory",
        "https://team.example.test/mcp",
      );
      const wave = Math.min(inventory, 1000);
      for (let batch = 0; batch < inventory / wave; batch += 1) {
        app.upstream.controls.tools = Array.from(
          { length: wave },
          (_, index) => ({
            name: `tool_${batch}_${index}_${"a".repeat(108)}`,
            inputSchema: { type: "object" },
          }),
        );
        expect(await app.probe(page, studio, connectionId)).toHaveLength(wave);
      }
      app.upstream.controls.tools = [];
      await app.probe(page, studio, connectionId);
      await app.stop();
      const original = join(installation.directory, "large.pby");
      const first = join(installation.directory, "large-restored");
      const exported = await commands.export(installation.dataDir, original);
      expect(exported.code, exported.stderr).toBe(0);
      const copied = await commands.restore(first, original);
      expect(copied.code, copied.stderr).toBe(0);
      const stored = join(first, "patchbay.sqlite");
      const originalBytes = await databaseDigest(stored);
      const before = privateReport(first);
      if (inventory === 3000) {
        expect(
          Buffer.byteLength(JSON.stringify(before.policy)),
        ).toBeGreaterThan(512 * 1024);
      }
      const preview = await commands.review(first, studio);
      expect(preview.code, preview.stderr).toBe(0);
      expect(await databaseDigest(stored)).toEqual(originalBytes);
      const invalid = await commands.review(
        first,
        studio,
        `sha256:${"a".repeat(64)}`,
      );
      expect(invalid.stderr).toContain("RESTORE_REVIEW_REQUIRED");
      expect(await databaseDigest(stored)).toEqual(originalBytes);
      const inspected = JSON.parse(preview.stdout);
      expect(inspected.policy.connections[0].tools).toHaveLength(inventory);
      const approved = await commands.review(
        first,
        studio,
        inspected.acknowledgmentDigest,
      );
      expect(approved.code, approved.stderr).toBe(0);
      const after = privateReport(first);
      expect(after.otherState).toEqual(before.otherState);
      expect(await after.marker).toEqual(await before.marker);
      expect(after.policy).toEqual({
        ...before.policy,
        collaborative: {
          ...before.policy.collaborative,
          workspaces: before.policy.collaborative?.workspaces.map((policy) =>
            policy.id === inspected.policy.id
              ? { ...policy, state: "reviewed" }
              : policy,
          ),
        },
      });
      const second = join(installation.directory, "large-restored-again");
      const secondArchive = join(installation.directory, "large-again.pby");
      const reexported = await commands.export(first, secondArchive);
      expect(reexported.code, reexported.stderr).toBe(0);
      const legacyArchive = join(installation.directory, "legacy-report.pby");
      if (inventory === 1) {
        await transformArtifact(
          secondArchive,
          legacyArchive,
          restoreBackupSecret,
          ({ components }) =>
            damageSnapshot(
              components,
              join(installation.directory, "legacy-report.sqlite"),
              (database) => {
                const stored = database
                  .prepare("SELECT value FROM restore_state")
                  .pluck()
                  .get();
                const oldReport = restoreReportSchema.parse(
                  JSON.parse(String(stored)),
                );
                for (const entry of oldReport.connections) {
                  Reflect.deleteProperty(entry, "workspaceEvidence");
                }
                database
                  .prepare("UPDATE restore_state SET value = ?")
                  .run(JSON.stringify(oldReport));
              },
            ),
        );
      }
      const restored = await commands.restore(
        second,
        inventory === 1 ? legacyArchive : secondArchive,
      );
      expect(restored.code, restored.stderr).toBe(0);
      const again = restoreReportSchema.parse(JSON.parse(restored.stdout));
      expect(again.collaborative?.workspaces).toEqual(
        before.policy.collaborative?.workspaces,
      );
      expect(
        again.collaborative?.workspaces.some(({ id }) => id === otherId),
      ).toBe(true);
    } finally {
      await app.close();
    }
  });
}
