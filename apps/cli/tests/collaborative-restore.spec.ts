import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  githubAuthorizationSchema,
  restoreReportSchema,
} from "@patchbay/contracts";
import type { Page } from "@playwright/test";
import {
  authorizeNotionConnection,
  botInstallation,
  connectBot,
  createBot,
  createSharedWorkspace,
  issueBotToken,
  issueHumanToken,
  setBotGrant,
} from "./bot-installation.js";
import { controlledClient } from "./consumer-client.js";
import { friend, operator } from "./github-fixture.js";
import { httpRequest } from "./http.js";
import { createInstallation, expect, test } from "./installation.js";
import { damageSnapshot, transformArtifact } from "./restore-artifact.js";
import { restoreBackupSecret } from "./restore-fixture.js";
import { upstreamOAuthFixture } from "./upstream-oauth.js";

const replacement = {
  id: 715,
  login: "replacement",
  email: "replacement@example.test",
};

async function signIn(page: Page, origin: string, email: string) {
  await page.goto(`${origin}/login`);
  await page.getByRole("button", { name: "Sign in with GitHub" }).click();
  await expect(page.getByText(email, { exact: true })).toBeVisible();
}

async function reviewConnection(page: Page, detail: string) {
  await page.goto(detail);
  await expect(
    page.getByRole("heading", { name: "Review archived Connection" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Confirm archived binding" }).click();
  await expect(
    page.getByRole("heading", { name: "Review archived Connection" }),
  ).toHaveCount(0);
}

test("stopped collaborative restore requires fresh authority and Workspace policy review", async ({
  installation,
  browser,
  page,
}) => {
  test.setTimeout(120_000);
  const delegated = await upstreamOAuthFixture(true, "https://mcp.notion.com");
  delegated.controls.scope = "default";
  delegated.controls.resource = `${delegated.origin}/mcp`;
  delegated.controls.account = "archived";
  const app = await botInstallation(installation, delegated);
  const friendContext = await browser.newContext();
  const replacementContext = await browser.newContext();
  const publicListener = await createInstallation();
  const clients: Awaited<ReturnType<typeof connectBot>>[] = [];
  const { origin } = new URL(installation.url);
  const headers = {
    Origin: origin,
    "X-Patchbay-Request": "1",
    "Content-Type": "application/json",
  };
  const archive = join(installation.directory, "collaborative.pby");
  const destination = join(installation.directory, "restored");
  let archivedClient: Awaited<ReturnType<typeof controlledClient>> | undefined;
  const launch = (args: string[], input?: string) =>
    installation.launch(args, false, input).result();
  const restore = (dataDir: string, input = archive, targetOrigin = origin) =>
    launch(
      [
        "backup",
        "restore",
        "--input",
        input,
        "--data-dir",
        dataDir,
        "--origin",
        targetOrigin,
        "--backup-secret-stdin",
        "--yes",
        "--json",
      ],
      restoreBackupSecret,
    );
  const get = (browserPage: Page, path: string) =>
    browserPage.request.get(origin + path);
  const post = (browserPage: Page, path: string, data: object = {}) =>
    browserPage.request.post(origin + path, { headers, data });
  const workspaceId = (path: string) => path.split("/").at(-1) ?? "";
  const toolTraffic = () =>
    delegated.resource.calls.filter(({ method }) => method === "tools/call");
  const sendMcp = (
    token: string,
    port = installation.port,
    host = new URL(origin).host,
  ) =>
    httpRequest(`http://127.0.0.1:${port}/mcp`, {
      method: "POST",
      headers: {
        Host: host,
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-11-25",
          capabilities: {},
          clientInfo: { name: "Restore fixture", version: "1" },
        },
      }),
    });
  try {
    const personal = await app.claim(page);
    const original = await installation.status();
    const studio = await createSharedWorkspace(page, "Archived Studio");
    const otherCreated = await post(page, "/api/workspaces", {
      name: "Separate Workspace",
    });
    expect(otherCreated.status(), await otherCreated.text()).toBe(201);
    const other = `/workspaces/${(await otherCreated.json()).id}`;
    const member = await friendContext.newPage();
    await app.invite(page, member, studio, friend, "Workspace Member");
    const roster = await get(page, `/api${studio}/members`);
    const rosterBody = await roster.json();
    const archivedMember = rosterBody.members.find(
      (saved: { name: string }) => saved.name === friend.login,
    );
    expect(archivedMember).toMatchObject({ role: "member" });

    await page.goto(origin + studio);
    const oauthId = await authorizeNotionConnection(page, studio, delegated);
    const originalTools = await app.probe(page, studio, oauthId);
    const oldTarget = originalTools.find(({ name }) => name === "search");
    expect(oldTarget).toBeDefined();
    const staticId = await app.connect(
      page,
      personal,
      "Personal static",
      "https://team.example.test/mcp",
    );
    await app.probe(page, personal, staticId);
    const detail = `${studio}/connections/${oauthId}`;
    const oauth = `/api${detail}/oauth`;
    await page.goto(origin + studio);
    await createBot(page, "Studio Bot");
    const botPath = new URL(page.url()).pathname;
    const botId = workspaceId(botPath);
    const archivedBotToken = await issueBotToken(page, "Archived Bot token");
    await page.goto(`${origin}${detail}/access`);
    await setBotGrant(page, "Studio Bot", "All tools");
    const friendRow = page
      .getByRole("table", { name: "Member Connection Grants" })
      .getByRole("row", { name: /friend@example.test/ });
    await friendRow.getByRole("button", { name: "Edit grant" }).click();
    await page
      .getByRole("radio", { name: "Selected tools", exact: true })
      .check();
    await page.getByRole("checkbox", { name: "search", exact: true }).check();
    await page.getByRole("button", { name: "Save grant" }).click();
    await expect(friendRow).toContainText("Selected tools");
    const oldBot = await connectBot(app.resource, archivedBotToken);
    clients.push(oldBot);
    const invoke = (client: typeof oldBot, target = oldTarget) => {
      if (!target) {
        throw new Error("Expected a provider tool target.");
      }
      const { name: _name, ...binding } = target;
      return client.callTool({
        name: "patchbay.call",
        arguments: { ...binding, arguments: { query: "Restore fixture" } },
      });
    };
    await invoke(oldBot);
    expect(toolTraffic().at(-1)?.authorization).toContain(
      "Bearer access-archived",
    );
    archivedClient = await controlledClient(
      origin,
      "Archived human",
      "none",
      true,
      "mcp",
      fetch,
      "localhost",
    );
    const consent = archivedClient.authorization(app.resource);
    await member.goto(consent.url);
    await member
      .getByRole("button", { name: "Authorize client", exact: true })
      .click();
    await expect(
      member.getByRole("heading", { name: "Client callback received" }),
    ).toBeVisible();
    const oldHuman = await archivedClient.exchange(
      archivedClient.callbacks.at(-1)?.searchParams.get("code") ?? "",
      consent.verifier,
      app.resource,
    );
    expect(oldHuman.status).toBe(200);
    const humanTokens: { access_token: string; refresh_token: string } =
      await oldHuman.json();
    expect(humanTokens.refresh_token).toBeTruthy();
    const pendingConsent = await friendContext.newPage();
    await pendingConsent.goto(archivedClient.authorization(app.resource).url);
    await expect(
      pendingConsent.getByRole("button", {
        name: "Authorize client",
        exact: true,
      }),
    ).toBeVisible();
    const pendingConsentUrl = pendingConsent.url();
    const oldBrowser = await browser.newContext({
      storageState: await page.context().storageState(),
    });
    const staleBrowser = await oldBrowser.newPage();
    const connectionDetails = await (await get(page, `/api${detail}`)).json();
    const beginOld = await post(page, `${oauth}/start`, {
      revision: connectionDetails.revision,
    });
    expect(beginOld.status(), await beginOld.text()).toBe(200);
    const pendingCallback = await delegated.callback(
      (await beginOld.json()).authorizationUrl,
    );

    await page.goto(origin + studio);
    await page.getByRole("link", { name: "Invite member" }).click();
    await page.getByLabel("Recipient email").fill(replacement.email);
    await page
      .getByRole("radio", { name: "Workspace Member", exact: true })
      .check();
    await page.getByRole("button", { name: "Create invitation" }).click();
    const inviteLink = page.getByRole("textbox", { name: "Invitation link" });
    await expect(inviteLink).toHaveValue(/\/invitations\//);
    const invitation = await inviteLink.inputValue();
    app.github.select(replacement);
    await app.github.intercept(replacementContext);
    const invitee = await replacementContext.newPage();
    await invitee.goto(invitation);
    await invitee.getByRole("button", { name: "Continue with GitHub" }).click();
    await expect(
      invitee.getByRole("button", { name: "Accept invitation" }),
    ).toBeVisible();
    for (const actor of [page, member]) {
      expect(
        (await get(actor, "/api/management/v1/backup/status")).status(),
      ).toBe(404);
    }
    const exportArgs = [
      "backup",
      "export",
      "--data-dir",
      installation.dataDir,
      "--output",
      archive,
      "--backup-secret-stdin",
    ];
    const liveExport = await launch(exportArgs, restoreBackupSecret);
    expect(liveExport.stderr).toContain("INSTALLATION_BUSY");
    await app.stop();
    const recoveryFile = join(installation.directory, "old-recovery");
    const oldProof = await launch([
      "operator",
      "recover",
      "--data-dir",
      installation.dataDir,
      "--output",
      recoveryFile,
    ]);
    expect(oldProof.code, oldProof.stderr).toBe(0);
    const recoveryCode = (await readFile(recoveryFile, "utf8")).trim();
    await app.restart();
    const recovery = await post(staleBrowser, "/api/identity/recovery", {
      code: recoveryCode,
    });
    expect(recovery.status(), await recovery.text()).toBe(200);
    const recoveryUrl = githubAuthorizationSchema.parse(
      await recovery.json(),
    ).url;
    const recoveryRedirect = (
      await app.github.authorize(new URL(recoveryUrl))
    ).headers.get("location");
    expect(recoveryRedirect).toBeTruthy();
    await app.stop();
    const exported = await launch(exportArgs, restoreBackupSecret);
    expect(exported.code, exported.stderr).toBe(0);
    await app.restart();
    const removal = await page.request.delete(
      `${origin}/api${studio}/members/${archivedMember.id}`,
      { headers, data: {} },
    );
    expect(removal.ok(), await removal.text()).toBe(true);
    expect((await get(member, `/api${studio}`)).ok()).toBe(false);
    await app.stop();

    const badOriginDestination = join(installation.directory, "invalid-origin");
    const badOrigin = await restore(
      badOriginDestination,
      archive,
      "http://restore.example.test",
    );
    expect(badOrigin.stderr).toContain("RESTORE_ORIGIN_INVALID");
    await expect(access(badOriginDestination)).rejects.toMatchObject({
      code: "ENOENT",
    });
    const restoreResult = await restore(destination);
    expect(restoreResult.code, restoreResult.stderr).toBe(0);
    const report = restoreReportSchema.parse(JSON.parse(restoreResult.stdout));
    expect(report).toMatchObject({
      installationId: original.installationId,
      collaborative: { operator: "local-setup-required" },
      resetCounts: {
        bot_token: 1,
        user_client_authorization: 1,
        collaborative_invitation: 1,
        collaborative_verification: 1,
        operator_setup_continuation: 1,
        installation_operator: 1,
      },
    });
    expect(report.collaborative?.workspaces.map((ws) => ws.id).sort()).toEqual(
      [workspaceId(studio), workspaceId(other)].sort(),
    );
    expect(restoreResult.stdout).not.toContain(archivedBotToken);
    expect(restoreResult.stdout).not.toContain(humanTokens.access_token);

    const invalid = join(installation.directory, "invalid-grants.pby");
    await transformArtifact(
      archive,
      invalid,
      restoreBackupSecret,
      ({ components }) =>
        damageSnapshot(
          components,
          join(installation.directory, "invalid.sqlite"),
          (database) => {
            database
              .prepare("UPDATE bot_connection_grant SET connection_id = ?")
              .run(staticId);
          },
        ),
    );
    const invalidDestination = join(installation.directory, "invalid-restored");
    const rejected = await restore(invalidDestination, invalid);
    expect(rejected.stderr).toContain("BACKUP_INVALID");
    await expect(access(invalidDestination)).rejects.toMatchObject({
      code: "ENOENT",
    });

    const setupFile = join(installation.directory, "fresh-operator");
    const setup = await launch([
      "operator",
      "setup",
      "--data-dir",
      destination,
      "--output",
      setupFile,
    ]);
    expect(setup.code, setup.stderr).toBe(0);
    const publicFlags = [
      "--public-origin",
      "https://restore.example.test",
      "--public-port",
      String(publicListener.port),
      "--public-bot",
      botId,
    ];
    let server = app.launchRestored(destination, publicFlags);
    await server.ready();
    expect(await installation.status()).toMatchObject({
      installationId: original.installationId,
      setup: "required",
    });
    expect((await get(staleBrowser, "/api/workspaces")).ok()).toBe(false);
    expect((await sendMcp(archivedBotToken)).status).toBe(401);
    expect(
      (
        await sendMcp(
          archivedBotToken,
          publicListener.port,
          "restore.example.test",
        )
      ).status,
    ).toBe(401);
    expect((await sendMcp(humanTokens.access_token)).status).toBe(401);
    expect(
      (await archivedClient.refresh(humanTokens.refresh_token, app.resource))
        .ok,
    ).toBe(false);
    expect(
      (await get(pendingConsent, new URL(pendingConsentUrl).pathname)).ok(),
    ).toBe(false);
    const oldGitHubExchanges = app.github.tokenExchanges;
    await staleBrowser.request.get(recoveryRedirect ?? "", { maxRedirects: 0 });
    expect(app.github.tokenExchanges).toBe(oldGitHubExchanges);
    expect(
      (
        await post(staleBrowser, "/api/identity/recovery", {
          code: recoveryCode,
        })
      ).ok(),
    ).toBe(false);

    await invitee.goto(`${origin}/setup`);
    await invitee
      .getByLabel("Setup code", { exact: true })
      .fill((await readFile(setupFile, "utf8")).trim());
    await invitee.getByRole("button", { name: "Continue with GitHub" }).click();
    await invitee
      .getByRole("button", { name: "Confirm Installation Operator" })
      .click();
    await expect(
      invitee.getByRole("heading", { name: "Personal Workspace" }),
    ).toBeVisible();
    expect(await installation.status()).toMatchObject({ setup: "complete" });
    expect((await get(invitee, `/api${studio}`)).ok()).toBe(false);
    const configureSignup = (actor: Page) =>
      actor.request.patch(`${origin}/api/installation/public-signup`, {
        headers,
        data: { publicSignup: false },
      });
    expect((await configureSignup(invitee)).ok()).toBe(true);
    app.github.select(operator);
    await signIn(page, origin, operator.email);
    expect((await configureSignup(page)).ok()).toBe(false);
    app.github.select(friend);
    await signIn(member, origin, friend.email);
    const freshWorkspaces = await (await get(member, "/api/workspaces")).json();
    expect(freshWorkspaces.shared).toEqual([]);
    expect(
      (await get(page, `/api${personal}/connections/${staticId}`)).ok(),
    ).toBe(true);
    expect((await get(page, `/api${studio}/members`)).ok()).toBe(false);
    expect((await get(member, `/api${detail}`)).ok()).toBe(false);
    const early = await issueHumanToken(member, app.resource);
    const freshHuman = await connectBot(app.resource, early);
    clients.push(freshHuman);
    delegated.traffic.length = 0;
    delegated.resource.calls.length = 0;
    app.upstream.calls.length = 0;
    await expect(invoke(freshHuman)).rejects.toMatchObject({
      data: { code: "TOOL_UNAVAILABLE" },
    });
    expect(delegated.traffic).toEqual([]);
    expect(app.upstream.calls).toEqual([]);

    const workspaceReviewArgs = [
      "backup",
      "review-workspace",
      "--data-dir",
      destination,
      "--workspace",
      workspaceId(studio),
      "--json",
    ];
    expect((await launch(workspaceReviewArgs)).stderr).toContain(
      "INSTALLATION_BUSY",
    );
    await server.stop();
    const preview = await launch(workspaceReviewArgs);
    expect(preview.code, preview.stderr).toBe(0);
    const reviewed = JSON.parse(preview.stdout);
    expect(reviewed).toMatchObject({
      exportTime: report.exportTime,
      policy: {
        id: workspaceId(studio),
        name: "Archived Studio",
        state: "review-required",
        members: expect.arrayContaining([
          expect.objectContaining({ id: archivedMember.id, role: "member" }),
        ]),
        grants: expect.arrayContaining([
          expect.objectContaining({
            connectionId: oauthId,
            subjectId: archivedMember.id,
            mode: "selected",
          }),
          expect.objectContaining({
            connectionId: oauthId,
            subjectId: botId,
            mode: "all",
          }),
        ]),
      },
    });
    expect(
      (
        await launch([
          ...workspaceReviewArgs,
          "--acknowledge",
          `sha256:${"0".repeat(64)}`,
        ])
      ).stderr,
    ).toContain("RESTORE_REVIEW_REQUIRED");
    const approval = await launch([
      ...workspaceReviewArgs,
      "--acknowledge",
      reviewed.acknowledgmentDigest,
    ]);
    expect(approval.code, approval.stderr).toBe(0);
    expect(JSON.parse(approval.stdout)).toMatchObject({
      policy: { state: "reviewed" },
    });
    server = app.launchRestored(destination, publicFlags);
    await server.ready();
    expect((await get(invitee, `/api${studio}`)).ok()).toBe(false);
    expect((await get(page, `/api${other}`)).ok()).toBe(false);
    const restoredRoster = await (
      await get(page, `/api${studio}/members`)
    ).json();
    expect(restoredRoster.members).toContainEqual(archivedMember);
    expect((await get(member, `/api${detail}`)).ok()).toBe(true);
    await invitee.goto(invitation);
    await expect(
      invitee.getByRole("heading", { name: "Invitation unavailable" }),
    ).toBeVisible();
    const blocked = await post(page, `/api${detail}/probe`);
    expect(await blocked.json()).toMatchObject({
      error: { code: "RESTORE_REVIEW_REQUIRED" },
    });
    expect(
      (
        await post(page, `${oauth}/start`, {
          revision: connectionDetails.revision,
        })
      ).ok(),
    ).toBe(false);
    expect(
      (
        await post(page, `${pendingCallback.pathname}/complete`, {
          query: pendingCallback.search,
        })
      ).ok(),
    ).toBe(false);
    const reconnectedHuman = await connectBot(app.resource, early);
    clients.push(reconnectedHuman);
    await expect(invoke(reconnectedHuman)).rejects.toMatchObject({
      data: { code: "TOOL_UNAVAILABLE" },
    });
    expect(delegated.traffic).toEqual([]);
    expect(toolTraffic()).toEqual([]);

    await page.goto(origin + botPath);
    await expect(
      page.getByRole("heading", { name: "Studio Bot" }),
    ).toBeVisible();
    await expect(
      page.getByText("Archived Bot token", { exact: true }),
    ).toHaveCount(0);
    const freshBotToken = await issueBotToken(page, "Fresh Bot token");
    expect(freshBotToken).not.toBe(archivedBotToken);
    const freshBot = await connectBot(app.resource, freshBotToken);
    clients.push(freshBot);
    await expect(invoke(freshBot)).rejects.toMatchObject({
      data: { code: "TOOL_UNAVAILABLE" },
    });
    expect(delegated.traffic).toEqual([]);

    await reviewConnection(page, origin + detail);
    const noConsent = await post(page, `/api${detail}/probe`);
    expect(await noConsent.json()).toMatchObject({
      error: { code: "RESTORE_REVIEW_REQUIRED" },
    });
    expect(delegated.traffic).toEqual([]);
    delegated.controls.account = "fresh";
    await page.goto(`${origin}${detail}/authentication`);
    await page.getByRole("button", { name: "Sign in to Notion" }).click();
    await page.getByRole("link", { name: "Approve fixture access" }).click();
    await page
      .getByRole("button", { name: "Confirm and use this account" })
      .click();
    await expect(
      page.getByText(
        "Refresh tools to finish checking this restored Connection.",
      ),
    ).toBeVisible();
    const repairedTools = await app.probe(page, studio, oauthId);
    const repairedTarget = repairedTools.find(({ name }) => name === "search");
    expect(repairedTarget).toMatchObject({
      connectionId: oauthId,
      toolId: oldTarget?.toolId,
    });
    await invoke(freshBot, repairedTarget);
    expect(toolTraffic().at(-1)?.authorization).toContain(
      "Bearer access-fresh",
    );
    const tokenRequests = delegated.traffic.filter(
      ({ path }) => path === "/token",
    );
    expect(tokenRequests).toHaveLength(1);
    expect(JSON.stringify(tokenRequests)).not.toContain("refresh-archived");
    const beforeGrantReview = toolTraffic().length;
    await expect(
      invoke(reconnectedHuman, repairedTarget),
    ).rejects.toMatchObject({
      data: { code: "TOOL_UNAVAILABLE" },
    });
    expect(toolTraffic()).toHaveLength(beforeGrantReview);
    await page.goto(`${origin}${detail}/access`);
    await expect(friendRow).toContainText("Review required");
    await friendRow.getByRole("button", { name: "Edit grant" }).click();
    await page.getByRole("checkbox", { name: "search", exact: true }).check();
    await page.getByRole("button", { name: "Save grant" }).click();
    await expect(friendRow).not.toContainText("Review required");
    await invoke(reconnectedHuman, repairedTarget);

    const personalDetail = `${personal}/connections/${staticId}`;
    const beforeStaticReview = await post(page, `/api${personalDetail}/probe`);
    expect(await beforeStaticReview.json()).toMatchObject({
      error: { code: "RESTORE_REVIEW_REQUIRED" },
    });
    expect(app.upstream.calls).toEqual([]);
    await reviewConnection(page, origin + personalDetail);
    await app.probe(page, personal, staticId);
    expect(app.upstream.calls.length).toBeGreaterThan(0);
    expect(
      (
        await sendMcp(
          archivedBotToken,
          publicListener.port,
          "restore.example.test",
        )
      ).status,
    ).toBe(401);
    expect((await sendMcp(humanTokens.access_token)).status).toBe(401);
    await server.stop();
    const secondDirectory = join(installation.directory, "restored-again");
    const secondRestore = await restore(secondDirectory);
    expect(secondRestore.code, secondRestore.stderr).toBe(0);
    const secondServer = app.launchRestored(secondDirectory, publicFlags);
    await secondServer.ready();
    expect(
      (
        await sendMcp(
          freshBotToken,
          publicListener.port,
          "restore.example.test",
        )
      ).status,
    ).toBe(401);
    expect((await sendMcp(early)).status).toBe(401);
    expect((await get(invitee, "/api/workspaces")).ok()).toBe(false);
    await secondServer.stop();
    await oldBrowser.close();
  } finally {
    await Promise.all(clients.map((client) => client.close()));
    await archivedClient?.close();
    await publicListener.dispose();
    await friendContext.close();
    await replacementContext.close();
    await app.close();
    await delegated.close();
  }
});
