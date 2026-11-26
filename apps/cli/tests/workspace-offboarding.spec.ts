import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  authorizeNotionConnection,
  botInstallation,
  connectBot,
  connectHumanClient,
  createBot,
  createSharedWorkspace,
  issueBotToken,
  issueHumanToken,
  setBotGrant,
} from "./bot-installation.js";
import { shortcutClient } from "./connection-shortcut-client.js";
import { friend } from "./github-fixture.js";
import { expect, test } from "./installation.js";
import {
  notionFixture,
  privateToken,
  replacementToken,
  workToken,
} from "./notion.js";
import { upstreamOAuthFixture } from "./upstream-oauth.js";

test("rejecting an Owner directory leaves its retained launcher usable", async ({
  installation,
}) => {
  const launcher = process.env.PATCHBAY_PILOT_OWNER_LAUNCHER;
  test.skip(!launcher, "Requires the retained Owner launcher.");
  const args = [
    "serve",
    "--data-dir",
    installation.dataDir,
    "--port",
    String(installation.port),
  ];
  const original = installation.launch(args, false, undefined, {}, launcher);
  await original.ready();
  const before = await installation.status();
  await original.stop();
  const publication = join(installation.dataDir, "installation-state.json");
  const marker = await readFile(publication);
  const rejected = await installation
    .launch([
      "operator",
      "setup",
      "--data-dir",
      installation.dataDir,
      "--output",
      join(installation.directory, "unexpected-proof"),
    ])
    .result();
  expect(rejected.code).not.toBe(0);
  expect(rejected.stderr).toContain("Owner installation");
  const workspaceReview = await installation
    .launch([
      "backup",
      "review-workspace",
      "--data-dir",
      installation.dataDir,
      "--workspace",
      "11111111-1111-4111-8111-111111111111",
    ])
    .result();
  expect(workspaceReview.code).not.toBe(0);
  expect(workspaceReview.stderr).toContain("Owner installation");
  expect(await readFile(publication)).toEqual(marker);
  const reopened = installation.launch(args, false, undefined, {}, launcher);
  await reopened.ready();
  expect(await installation.status()).toEqual(before);
  await reopened.stop();
  const upgraded = installation.serve();
  await upgraded.ready();
  expect(await installation.status()).toEqual(before);
});

test("a stale Shared OAuth screen cannot reconnect or disconnect after an account switch", async ({
  browser,
  context,
  page,
  installation,
}) => {
  const delegated = await upstreamOAuthFixture(true, "https://mcp.notion.com");
  delegated.controls.scope = "default";
  delegated.controls.resource = `${delegated.origin}/mcp`;
  const app = await botInstallation(installation, delegated);
  const friendContext = await browser.newContext();
  try {
    await app.claim(page);
    const studio = await createSharedWorkspace(page, "Studio");
    const member = await friendContext.newPage();
    await app.invite(page, member, studio, friend, "Workspace Admin");
    await page.goto(installation.url + studio);
    const id = await authorizeNotionConnection(page, studio, delegated);
    const detail = `${installation.url}${studio}/connections/${id}`;
    const oauth = `${detail}/authentication`;
    const staleDisconnect = await context.newPage();
    await page.goto(oauth);
    await staleDisconnect.goto(oauth);
    const authorize = page.getByRole("button", { name: "Sign in to Notion" });
    const disconnect = staleDisconnect.getByRole("button", {
      name: "Disconnect locally",
    });
    await expect(authorize).toBeEnabled();
    await expect(disconnect).toBeEnabled();
    const api = `${installation.url}/api${studio}/connections/${id}`;
    const before = await (await member.request.get(api)).json();
    const flowCookies = async () =>
      (await context.cookies()).filter(({ name }) =>
        name.startsWith("patchbay-upstream-"),
      );
    await context.clearCookies();
    const newLogin = await context.newPage();
    app.github.select(friend);
    await newLogin.goto(`${installation.url}/login`);
    await newLogin.getByRole("button", { name: "Sign in with GitHub" }).click();
    await expect(
      newLogin.getByText(friend.email, { exact: true }),
    ).toBeVisible();
    await newLogin.goto(oauth);
    await expect(
      newLogin.getByRole("button", { name: "Disconnect locally" }),
    ).toBeEnabled();
    const cookies = await flowCookies();
    const providerTraffic = delegated.traffic.length;
    const startResponse = page.waitForResponse(
      (response) => response.url() === `${api}/oauth/start`,
    );
    await authorize.click();
    const start = await startResponse;
    const disconnectResponse = staleDisconnect.waitForResponse(
      (response) => response.url() === `${api}/oauth/disconnect`,
    );
    await disconnect.click();
    const disconnected = await disconnectResponse;
    expect([start.ok(), disconnected.ok()]).toEqual([false, false]);
    for (const response of [start, disconnected]) {
      expect(await response.json()).toMatchObject({
        error: { code: "WORKSPACE_UNAVAILABLE" },
      });
    }
    expect(await flowCookies()).toEqual(cookies);
    expect(delegated.traffic.length).toBe(providerTraffic);
    expect(await (await newLogin.request.get(api)).json()).toEqual(before);
  } finally {
    await friendContext.close();
    await app.close();
    await delegated.close();
  }
});

test("removing a member immediately withdraws their Shared Workspace access", async ({
  browser,
  page,
  installation,
}) => {
  const app = await botInstallation(installation);
  const friendContext = await browser.newContext();
  try {
    await app.claim(page);
    const workspace = await createSharedWorkspace(page, "Studio");
    const member = await friendContext.newPage();
    await app.invite(page, member, workspace, friend, "Workspace Admin");
    const url = `${installation.url}/api${workspace}`;
    const roster = await page.request.get(`${url}/members`);
    expect(roster.status(), await roster.text()).toBe(200);
    const { members } = await roster.json();
    const departing = members.find(
      (entry: { name: string }) => entry.name === friend.login,
    );
    expect(departing?.id).toBeTruthy();
    const response = await page.request.delete(
      `${url}/members/${departing.id}`,
      {
        headers: { Origin: installation.url, "X-Patchbay-Request": "1" },
        data: {},
      },
    );
    expect(response.status(), await response.text()).toBe(200);
    expect((await member.request.get(url)).ok()).toBe(false);
    const workspaces = await member.request.get(
      `${installation.url}/api/workspaces`,
    );
    expect(await workspaces.json()).toMatchObject({
      personal: { id: expect.any(String) },
      shared: [],
    });
  } finally {
    await friendContext.close();
    await app.close();
  }
});

test("offboarding pauses supplied static credentials and preserves attested team authority", async ({
  browser,
  page,
  installation,
}) => {
  const app = await botInstallation(installation);
  const context = await browser.newContext();
  try {
    await app.claim(page);
    const workspace = await createSharedWorkspace(page, "Studio");
    const member = await context.newPage();
    await app.invite(page, member, workspace, friend, "Workspace Admin");
    const ambiguous = await app.connect(member, workspace, "Member supplied");
    const root = `${installation.url}/api${workspace}`;
    const request = {
      headers: { Origin: installation.url, "X-Patchbay-Request": "1" },
    };
    const team = await member.request.post(`${root}/connections`, {
      ...request,
      data: {
        name: "Team service",
        providerName: "Team fixture",
        endpoint: "https://mcp.notion.com/mcp",
        network: "public",
        allowPlaintextCredentials: false,
        protocolVersion: "2026-07-28",
        credential: {
          type: "bearer",
          secret: "original-team-token",
        },
      },
    });
    expect(team.status(), await team.text()).toBe(201);
    const teamConnection = await team.json();
    const teamId = teamConnection.id;
    const attested = await member.request.patch(
      `${root}/connections/${teamId}`,
      {
        ...request,
        data: {
          revision: teamConnection.revision,
          name: teamConnection.name,
          providerName: teamConnection.providerName,
          endpoint: teamConnection.endpoint,
          network: teamConnection.network,
          allowPlaintextCredentials: teamConnection.allowPlaintextCredentials,
          protocolVersion: teamConnection.protocolVersion,
          credential: {
            type: "bearer",
            secret: "team-token",
            teamControl: { resource: "Studio records", independent: true },
          },
        },
      },
    );
    expect(attested.status(), await attested.text()).toBe(200);
    const details = await page.request.get(`${root}/connections/${ambiguous}`);
    const {
      revision,
      name,
      providerName,
      endpoint,
      network,
      allowPlaintextCredentials,
    } = await details.json();
    const rebind = {
      revision,
      name,
      providerName,
      endpoint,
      network,
      allowPlaintextCredentials,
      protocolVersion: "2025-11-25",
    };
    const invalid = await page.request.patch(
      `${root}/connections/${ambiguous}`,
      {
        ...request,
        data: {
          ...rebind,
          credential: {
            type: "bearer",
            teamControl: {
              resource: "Pretend team authority",
              independent: true,
            },
          },
        },
      },
    );
    expect(invalid.status(), await invalid.text()).toBe(400);
    const ordinary = await page.request.patch(
      `${root}/connections/${ambiguous}`,
      {
        ...request,
        data: { ...rebind, credential: { type: "bearer" } },
      },
    );
    expect(ordinary.status(), await ordinary.text()).toBe(200);
    expect(await ordinary.json()).toMatchObject({
      id: ambiguous,
      paused: false,
    });
    await app.probe(member, workspace, ambiguous);
    await app.probe(member, workspace, teamId);
    const { members } = await (
      await page.request.get(`${root}/members`)
    ).json();
    await page.goto(installation.url + workspace);
    await createBot(page, "Studio Bot");
    const access = `${installation.url}${workspace}/connections/${ambiguous}/access`;
    await page.goto(access);
    const ownerGrant = page
      .getByRole("table", { name: "Member Connection Grants" })
      .getByRole("row", { name: /octocat/ });
    const botGrant = page
      .getByRole("table", { name: "Bot Connection Grants" })
      .getByRole("row", { name: /Studio Bot/ });
    await ownerGrant.getByRole("button", { name: "Edit grant" }).click();
    await page.getByRole("radio", { name: "All tools", exact: true }).check();
    await page.getByRole("button", { name: "Save grant" }).click();
    await expect(ownerGrant).toContainText("All tools");
    await setBotGrant(page, "Studio Bot", "All tools");
    const counts = [ownerGrant, botGrant].map((row) =>
      row.getByRole("cell").nth(2),
    );
    for (const count of counts) {
      await expect(count).toHaveText(/^[1-9]\d*$/);
    }
    const departing = members.find(
      (entry: { name: string }) => entry.name === friend.login,
    );
    expect(
      (
        await page.request.delete(`${root}/members/${departing.id}`, {
          ...request,
          data: {},
        })
      ).ok(),
    ).toBe(true);

    app.upstream.calls.length = 0;
    const denied = await page.request.post(
      `${root}/connections/${ambiguous}/probe`,
      { ...request, data: {} },
    );
    expect(denied.status(), await denied.text()).toBe(409);
    expect(await denied.json()).toMatchObject({
      error: { code: "WORKSPACE_CONNECTION_PAUSED" },
    });
    expect(app.upstream.calls).toEqual([]);
    await page.goto(access);
    for (const row of [ownerGrant, botGrant]) {
      await expect(row).toContainText("All tools");
      await expect(row.getByRole("cell").nth(2)).toHaveText("0");
      await expect(
        row.getByRole("button", { name: "Edit grant" }),
      ).toBeEnabled();
    }
    await expect(
      page.getByText("Connection paused. Saved grants remain editable."),
    ).toHaveCount(2);
    const paused = await (
      await page.request.get(`${root}/connections/${ambiguous}`)
    ).json();
    const repaired = await page.request.patch(
      `${root}/connections/${ambiguous}`,
      {
        ...request,
        data: {
          ...rebind,
          revision: paused.revision,
          credential: { type: "bearer", secret: "replacement-token" },
        },
      },
    );
    expect(repaired.status(), await repaired.text()).toBe(200);
    await app.probe(page, workspace, ambiguous);
    await page.goto(access);
    for (const count of counts) {
      await expect(count).toHaveText(/^[1-9]\d*$/);
    }
    await app.probe(page, workspace, teamId);
    expect(
      app.upstream.calls.some(
        (call) => call.authorization === "Bearer team-token",
      ),
    ).toBe(true);
  } finally {
    await context.close();
    await app.close();
  }
});

test("a departed OAuth supplier cannot complete consent and existing clients keep eligible access", async ({
  browser,
  page,
  installation,
}) => {
  test.setTimeout(90_000);
  await installation.freezeClock(Date.now());
  const delegated = await upstreamOAuthFixture(true, "https://mcp.notion.com");
  delegated.controls.scope = "default";
  delegated.controls.resource = `${delegated.origin}/mcp`;
  delegated.controls.account = "departing";
  delegated.controls.expiresIn = 120;
  const app = await botInstallation(installation, delegated);
  const context = await browser.newContext();
  const inviteeContext = await browser.newContext();
  const clients: Awaited<ReturnType<typeof connectBot>>[] = [];
  try {
    await app.claim(page);
    const studio = await createSharedWorkspace(page, "Studio");
    const headers = { Origin: installation.url, "X-Patchbay-Request": "1" };
    const otherResult = await page.request.post(
      `${installation.url}/api/workspaces`,
      {
        headers,
        data: { name: "Other Workspace" },
      },
    );
    expect(otherResult.status(), await otherResult.text()).toBe(201);
    const other = `/workspaces/${(await otherResult.json()).id}`;
    const departing = await context.newPage();
    await app.invite(page, departing, studio, friend, "Workspace Admin");
    const personal = await departing
      .getByRole("link", { name: "Personal Workspace (Personal)" })
      .getAttribute("href");
    expect(personal).toBeTruthy();
    await app.invite(page, departing, other, friend, "Workspace Admin");
    const personalId = await app.connect(
      departing,
      personal ?? "",
      "Personal service",
      "https://team.example.test/mcp",
    );
    const otherId = await app.connect(
      departing,
      other,
      "Other service",
      "https://team.example.test/mcp",
    );
    const root = `${installation.url}/api${studio}`;
    const team = await departing.request.post(`${root}/connections`, {
      headers,
      data: {
        name: "Team service",
        providerName: "Team service",
        endpoint: "https://team.example.test/mcp",
        network: "public",
        allowPlaintextCredentials: false,
        protocolVersion: "2026-07-28",
        credential: {
          type: "bearer",
          secret: "team-service",
          teamControl: { resource: "Studio shared service", independent: true },
        },
      },
    });
    expect(team.status(), await team.text()).toBe(201);
    const { id: teamId } = await team.json();
    async function grantMember(
      workspace: string,
      connectionId: string,
      name: string,
      mode: "All tools" | "Selected tools" = "All tools",
    ) {
      await page.goto(
        `${installation.url}${workspace}/connections/${connectionId}/access`,
      );
      const row = page
        .getByRole("table", { name: "Member Connection Grants" })
        .getByRole("row", { name: new RegExp(name) });
      await row.getByRole("button", { name: "Edit grant" }).click();
      await page.getByRole("radio", { name: mode, exact: true }).check();
      if (mode === "Selected tools") {
        await page
          .getByRole("checkbox", { name: "search", exact: true })
          .check();
      }
      await page.getByRole("button", { name: "Save grant" }).click();
      await expect(row.getByText(mode, { exact: true })).toBeVisible();
    }
    await grantMember(other, otherId, friend.login);
    await departing.goto(installation.url + studio);
    const oauthId = await authorizeNotionConnection(
      departing,
      studio,
      delegated,
    );
    await app.probe(departing, studio, oauthId);
    await app.probe(departing, studio, teamId);
    async function reviewSearchEffect() {
      await page.goto(
        `${installation.url}${studio}/connections/${oauthId}/tools`,
      );
      await page.getByRole("link", { name: "Review search" }).click();
      await page.getByRole("combobox", { name: "Reviewed effect" }).click();
      await page
        .getByRole("option", { name: "Read-only", exact: true })
        .click();
      await page.getByRole("button", { name: "Save classification" }).click();
      await expect(
        page
          .locator("[data-slot=badge]")
          .getByText("Read-only", { exact: true }),
      ).toBeVisible();
    }
    await reviewSearchEffect();
    for (const id of [oauthId, teamId]) {
      for (const user of [friend.login, "octocat"]) {
        await grantMember(
          studio,
          id,
          user,
          id === oauthId && user === "octocat" ? "Selected tools" : "All tools",
        );
      }
    }
    await departing.goto(installation.url + studio);
    await createBot(departing, "Studio Bot");
    const bot = await connectBot(
      app.resource,
      await issueBotToken(departing, "Studio token"),
    );
    clients.push(bot);
    for (const id of [oauthId, teamId]) {
      await departing.goto(
        `${installation.url}${studio}/connections/${id}/access`,
      );
      await setBotGrant(
        departing,
        "Studio Bot",
        id === oauthId ? "Read-only" : "All tools",
      );
    }
    const formerHuman = await connectHumanClient(departing, app.resource);
    clients.push(formerHuman);
    const ownerToken = await issueHumanToken(page, app.resource);
    const ownerHuman = await connectBot(app.resource, ownerToken);
    clients.push(ownerHuman);
    const shortcut = shortcutClient(app.resource, ownerToken, {
      server: { key: "offboarding-human", resourceVerified: true },
    });
    const protocol = await shortcut.bootstrap("sync Patchbay skills");
    const priorCatalog = await protocol.catalog();
    const originalEntry = priorCatalog.entries.find(
      (entry) => entry.connectionId === oauthId,
    );
    if (!originalEntry) {
      throw new Error("Expected the granted Shortcut before offboarding.");
    }
    expect(await protocol.bundle(priorCatalog, originalEntry)).toContain(
      oauthId,
    );
    async function tools(client: typeof bot) {
      const outcome = await client.callTool({
        name: "patchbay.search",
        arguments: {},
      });
      const value = outcome.structuredContent as {
        items: {
          connectionId: string;
          toolId: string;
          definitionFingerprint: string;
        }[];
      };
      return value.items;
    }
    async function invoke(client: typeof bot, id: string) {
      const found = (await tools(client)).find(
        ({ connectionId }) => connectionId === id,
      );
      if (!found) {
        throw new Error(`Connection ${id} is unavailable`);
      }
      const target = {
        connectionId: found.connectionId,
        toolId: found.toolId,
        definitionFingerprint: found.definitionFingerprint,
      };
      const result = await client.callTool({
        name: "patchbay.call",
        arguments: { ...target, arguments: { query: "Offboarding fixture" } },
      });
      expect(result.isError).not.toBe(true);
      return target;
    }
    const staleTarget = await invoke(formerHuman, oauthId);
    await invoke(ownerHuman, oauthId);
    await invoke(bot, oauthId);
    await invoke(bot, teamId);
    async function beginOAuth(browserPage: typeof page) {
      const base = `${root}/connections/${oauthId}`;
      const { revision } = await (await browserPage.request.get(base)).json();
      const start = await browserPage.request.post(`${base}/oauth/start`, {
        headers,
        data: { revision },
      });
      expect(start.status(), await start.text()).toBe(200);
      const { authorizationUrl, attemptId } = await start.json();
      const callback = await delegated.callback(String(authorizationUrl));
      return {
        attemptId: String(attemptId),
        complete: () =>
          browserPage.request.post(
            `${callback.origin}${callback.pathname}/complete`,
            {
              headers,
              data: { query: callback.search },
            },
          ),
      };
    }
    await departing.goto(installation.url + studio);
    await departing.getByRole("link", { name: "Invite member" }).click();
    const account = {
      id: 567,
      login: "invitee",
      email: "invitee@example.test",
    };
    await departing.getByLabel("Recipient email").fill(account.email);
    await departing
      .getByRole("radio", { name: "Workspace Member", exact: true })
      .check();
    await departing.getByRole("button", { name: "Create invitation" }).click();
    const link = departing.getByRole("textbox", { name: "Invitation link" });
    await expect(link).toHaveValue(/\/invitations\/[0-9a-f-]{36}$/);
    const invitee = await inviteeContext.newPage();
    app.github.select(account);
    await app.github.intercept(inviteeContext);
    await invitee.goto(await link.inputValue());
    await invitee.getByRole("button", { name: "Continue with GitHub" }).click();
    await expect(
      invitee.getByRole("button", { name: "Accept invitation" }),
    ).toBeVisible();

    await page.goto(installation.url + studio);
    const row = page.getByRole("listitem").filter({ hasText: friend.login });
    await expect(
      row.getByRole("button", { name: "Remove member" }),
    ).toBeEnabled();

    const stale = await beginOAuth(departing);
    const exchanges = () =>
      delegated.traffic.filter(({ path }) => path === "/token").length;
    const previousExchanges = exchanges();
    delegated.controls.holdToken = true;
    const completing = stale.complete();
    await expect.poll(() => delegated.held.length).toBe(1);
    await installation.advanceClock(65_000);
    const lateRefresh = bot
      .callTool({
        name: "patchbay.call",
        arguments: {
          ...staleTarget,
          arguments: { query: "Waiting for a refresh" },
        },
      })
      .catch((error: unknown) => ({ error }));
    await expect.poll(() => delegated.held.length).toBe(2);
    expect(exchanges()).toBe(previousExchanges + 2);
    const upstreamCalls = () =>
      delegated.resource.calls.filter(({ method }) => method === "tools/call")
        .length;
    const previousCalls = upstreamCalls();
    await row.getByRole("button", { name: "Remove member" }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Remove member" })
      .click();
    await expect(row).toHaveCount(0);
    const committed = await page.request.get(`${root}/members`);
    expect(committed.status(), await committed.text()).toBe(200);
    expect((await committed.json()).members).not.toContainEqual(
      expect.objectContaining({ name: friend.login }),
    );
    delegated.controls.holdToken = false;
    delegated.release();
    expect((await completing).ok()).toBe(false);
    await expect(lateRefresh).resolves.toMatchObject({
      error: { data: { code: "CONNECTION_REAUTH_REQUIRED" } },
    });
    expect(upstreamCalls()).toBe(previousCalls);
    await invitee.getByRole("button", { name: "Accept invitation" }).click();
    await expect(
      invitee.getByRole("heading", { name: "Invitation unavailable" }),
    ).toBeVisible();

    expect((await stale.complete()).ok()).toBe(false);
    expect(exchanges()).toBe(previousExchanges + 2);

    delegated.traffic.length = 0;
    expect((await protocol.catalog()).entries).not.toContainEqual(
      expect.objectContaining({ connectionId: oauthId }),
    );
    await expect(
      protocol.bundle(priorCatalog, originalEntry),
    ).rejects.toMatchObject({
      code: "TOOL_UNAVAILABLE",
    });
    expect(
      (await tools(formerHuman)).map(({ connectionId }) => connectionId).sort(),
    ).toEqual([personalId, otherId].sort());
    for (const stillAuthorized of [ownerHuman, bot]) {
      await expect(
        stillAuthorized.callTool({
          name: "patchbay.call",
          arguments: { ...staleTarget, arguments: { query: "Stale request" } },
        }),
      ).rejects.toMatchObject({ data: { code: "TOOL_UNAVAILABLE" } });
      await invoke(stillAuthorized, teamId);
    }
    expect(delegated.traffic).toEqual([]);
    expect(
      app.upstream.calls.some(
        ({ authorization }) => authorization === "Bearer team-service",
      ),
    ).toBe(true);

    const paused = await page.request.get(`${root}/connections/${oauthId}`);
    const pausedDetails = await paused.json();
    expect(pausedDetails).toMatchObject({ id: oauthId, paused: true });
    expect(JSON.stringify(pausedDetails)).not.toContain("access-departing");
    const removedAdmin = await departing.request.post(
      `${root}/connections/${oauthId}/oauth/start`,
      {
        headers,
        data: { revision: pausedDetails.revision },
      },
    );
    expect(removedAdmin.ok()).toBe(false);
    expect(delegated.traffic).toEqual([]);

    delegated.controls.account = "replacement";
    const repair = await beginOAuth(page);
    const completed = await repair.complete();
    expect(completed.status(), await completed.text()).toBe(200);
    const apply = await page.request.post(
      `${root}/connections/${oauthId}/oauth/confirm`,
      {
        headers,
        data: {
          attemptId: repair.attemptId,
          revision: pausedDetails.revision,
          confirmUnverifiedAccount: true,
        },
      },
    );
    expect(apply.status(), await apply.text()).toBe(200);
    const restoredCatalog = await protocol.catalog();
    expect(restoredCatalog.entries).toContainEqual(originalEntry);
    expect(await protocol.bundle(restoredCatalog, originalEntry)).toContain(
      oauthId,
    );
    await app.probe(page, studio, oauthId);
    expect(
      (await tools(ownerHuman)).some(
        ({ connectionId }) => connectionId === oauthId,
      ),
    ).toBe(false);
    await page.goto(
      `${installation.url}${studio}/connections/${oauthId}/access`,
    );
    const ownerGrant = page
      .getByRole("table", { name: "Member Connection Grants" })
      .getByRole("row", { name: /octocat/ });
    await expect(ownerGrant).toContainText("Selected tools");
    await expect(ownerGrant).toContainText("Review required");
    const botGrant = page
      .getByRole("table", { name: "Bot Connection Grants" })
      .getByRole("row", { name: /Studio Bot/ });
    await expect(botGrant).toContainText("Read-only");
    await expect(botGrant).toContainText("Review required");
    expect(
      (await tools(bot)).some(({ connectionId }) => connectionId === oauthId),
    ).toBe(false);
    await grantMember(studio, oauthId, "octocat", "Selected tools");
    await reviewSearchEffect();
    const restoredTarget = await invoke(ownerHuman, oauthId);
    expect(restoredTarget.toolId).toBe(staleTarget.toolId);
    expect(restoredTarget.definitionFingerprint).not.toBe(
      staleTarget.definitionFingerprint,
    );
    await invoke(bot, oauthId);
    expect(
      delegated.resource.calls.some(
        (call) =>
          call.method === "tools/call" &&
          call.authorization?.startsWith("Bearer access-replacement"),
      ),
    ).toBe(true);
    expect(
      await page.request
        .get(`${root}/connections/${oauthId}`)
        .then((response) => response.json()),
    ).toMatchObject({
      id: oauthId,
      paused: false,
    });
  } finally {
    delegated.release();
    await Promise.all(clients.map((client) => client.close()));
    await inviteeContext.close();
    await context.close();
    await app.close();
    await delegated.close();
  }
});

test("a departing supplier on an additional scope pauses the whole Connection", async ({
  browser,
  page,
  installation,
}) => {
  test.setTimeout(60_000);
  const app = await botInstallation(installation);
  const context = await browser.newContext();
  const repairerContext = await browser.newContext();
  try {
    await app.claim(page);
    const studio = await createSharedWorkspace(page, "Scope Studio");
    const departing = await context.newPage();
    await app.invite(page, departing, studio, friend, "Workspace Admin");
    const root = `${installation.url}/api${studio}`;
    const headers = { Origin: installation.url, "X-Patchbay-Request": "1" };
    const primary = await app.connect(page, studio, "Keeper supplied");
    const detail = `${root}/connections/${primary}`;
    const added = await departing.request.post(`${detail}/scopes`, {
      headers,
      data: {
        revision: 1,
        label: "Secondary",
        sourceIdentity: "Shared resource",
        confirmSameSource: true,
        credential: { type: "bearer", secret: "departing-secondary" },
      },
    });
    expect(added.status(), await added.text()).toBe(200);
    const { credentialScopes } = await added.json();
    const secondary = credentialScopes[0];
    expect(secondary).not.toHaveProperty("provenance");
    await app.probe(page, studio, primary);
    await page.goto(
      `${installation.url}${studio}/connections/${primary}/authentication`,
    );
    const credentials = page.getByRole("region", { name: "Credential scopes" });
    await expect(
      credentials.getByText("Shared resource", { exact: true }),
    ).toBeVisible();
    await expect(
      credentials.getByRole("article", { name: "Default token credential" }),
    ).toContainText("Used by 1 tool");
    await expect(
      credentials.getByRole("article", { name: "Secondary credential" }),
    ).toContainText("Saved");
    await expect(
      credentials.getByRole("link", { name: "Replace Secondary token" }),
    ).toHaveAttribute(
      "href",
      new RegExp(
        `${studio}/connections/${primary}/credentials/${secondary.id}$`,
      ),
    );
    await expect(
      credentials.getByRole("link", { name: "Add credential" }),
    ).toHaveCount(0);
    await expect(
      credentials.getByRole("link", { name: "Consolidate a saved Connection" }),
    ).toHaveCount(0);
    const { members } = await (
      await page.request.get(`${root}/members`)
    ).json();
    const target = members.find(
      (entry: { name: string }) => entry.name === friend.login,
    );
    const removal = await page.request.delete(`${root}/members/${target.id}`, {
      headers,
      data: {},
    });
    expect(removal.status(), await removal.text()).toBe(200);
    app.upstream.calls.length = 0;
    const paused = await page.request.post(`${detail}/probe`, {
      headers,
      data: {},
    });
    expect(paused.status(), await paused.text()).toBe(409);
    expect(app.upstream.calls).toEqual([]);
    const { revision } = await (await page.request.get(detail)).json();
    const failed = await page.request.patch(
      `${detail}/scopes/${secondary.id}`,
      {
        headers,
        data: {
          revision: revision - 1,
          credential: { type: "bearer", secret: "stale" },
        },
      },
    );
    expect(failed.status(), await failed.text()).toBe(409);
    expect(app.upstream.calls).toEqual([]);
    const repairerAccount = {
      id: 777,
      login: "repairer",
      email: "repairer@example.test",
    };
    const repairer = await repairerContext.newPage();
    await app.invite(
      page,
      repairer,
      studio,
      repairerAccount,
      "Workspace Admin",
    );
    const repairerRoster = await page.request.get(`${root}/members`);
    const repairerMember = (await repairerRoster.json()).members.find(
      (entry: { name: string }) => entry.name === repairerAccount.login,
    );

    // Prepare a separate invitation so the same User can rejoin while the old
    // repair is held immediately before its first provider request.
    await page.goto(installation.url + studio);
    await page.getByRole("link", { name: "Invite member" }).click();
    await page.getByLabel("Recipient email").fill(repairerAccount.email);
    await page
      .getByRole("radio", { name: "Workspace Admin", exact: true })
      .check();
    await page.getByRole("button", { name: "Create invitation" }).click();
    const link = page.getByRole("textbox", { name: "Invitation link" });
    await expect(link).toHaveValue(/\/invitations\/[0-9a-f-]{36}$/);
    const rejoin = await repairerContext.newPage();
    await rejoin.goto(await link.inputValue());
    await rejoin.getByRole("button", { name: "Continue with GitHub" }).click();
    const accept = rejoin.getByRole("button", { name: "Accept invitation" });
    await expect(accept).toBeVisible();

    const gate = await app.holdFinalDispatch(1);
    const pending = repairer.request.patch(`${detail}/scopes/${secondary.id}`, {
      headers,
      data: {
        revision,
        credential: { type: "bearer", secret: "previous-membership-repair" },
      },
    });
    try {
      await gate.reached();
      const withdrawn = await page.request.delete(
        `${root}/members/${repairerMember.id}`,
        {
          headers,
          data: {},
        },
      );
      expect(withdrawn.status(), await withdrawn.text()).toBe(200);
      await accept.click();
      await expect(rejoin).toHaveURL(installation.url + studio);
    } finally {
      await gate.release();
    }
    const previousMembership = await pending;
    expect(previousMembership.ok(), await previousMembership.text()).toBe(
      false,
    );
    expect(app.upstream.calls).toEqual([]);

    const repaired = await page.request.patch(
      `${detail}/scopes/${secondary.id}`,
      {
        headers,
        data: {
          revision,
          credential: { type: "bearer", secret: "replacement-secondary" },
        },
      },
    );
    expect(repaired.status(), await repaired.text()).toBe(200);
    expect(await repaired.json()).toMatchObject({
      id: primary,
      paused: false,
      credentialScopes: [{ id: secondary.id }],
    });
    expect(
      app.upstream.calls.every(
        (call) => call.authorization === "Bearer replacement-secondary",
      ),
    ).toBe(true);
    await app.probe(page, studio, primary);
    expect(
      new Set(app.upstream.calls.map(({ authorization }) => authorization)),
    ).toEqual(
      new Set(["Bearer Keeper supplied", "Bearer replacement-secondary"]),
    );
  } finally {
    await repairerContext.close();
    await context.close();
    await app.close();
  }
});

test("an upgraded Shared Connection with no supplier is paused until a verified replacement", async ({
  page,
  installation,
}) => {
  const retainedLauncher = process.env.PATCHBAY_PRE_OFFBOARDING_LAUNCHER;
  test.skip(
    !retainedLauncher,
    "Requires the retained release launcher from before credential provenance.",
  );
  const app = await botInstallation(installation, undefined, retainedLauncher);
  try {
    await app.claim(page);
    const studio = await createSharedWorkspace(page, "Retained Studio");
    const id = await app.connect(page, studio, "Unattributed service");
    await app.probe(page, studio, id);
    const root = `${installation.url}/api${studio}/connections`;
    const headers = { Origin: installation.url, "X-Patchbay-Request": "1" };
    const settings = {
      providerName: "Provider fixture",
      endpoint: "https://mcp.notion.com/mcp",
      network: "public",
      allowPlaintextCredentials: false,
      protocolVersion: "2026-07-28",
    };
    const anonymous = await page.request.post(root, {
      headers,
      data: { ...settings, name: "Anonymous", credential: { type: "none" } },
    });
    expect(anonymous.status(), await anonymous.text()).toBe(201);
    const { id: anonymousId } = await anonymous.json();
    await app.restart();

    const detail = `${root}/${id}`;
    const probe = () =>
      page.request.post(`${detail}/probe`, { headers, data: {} });
    const load = async () => {
      const response = await page.request.get(detail);
      expect(response.status(), await response.text()).toBe(200);
      return response.json();
    };
    app.upstream.calls.length = 0;
    expect((await probe()).status()).toBe(409);
    expect(app.upstream.calls).toEqual([]);
    const observed = await load();
    expect(observed).toMatchObject({ id, paused: true });
    const replace = async (secret: string) =>
      page.request.patch(detail, {
        headers,
        data: {
          ...settings,
          revision: observed.revision,
          name: observed.name,
          credential: { type: "bearer", secret },
        },
      });

    app.upstream.controls.mode = "unauthorized";
    const rejected = await replace("invalid-replacement");
    expect(rejected.ok()).toBe(false);
    expect(await load()).toMatchObject({ id, paused: true });
    expect(
      app.upstream.calls.every(
        ({ authorization }) => authorization === "Bearer invalid-replacement",
      ),
    ).toBe(true);

    app.upstream.controls.mode = "normal";
    app.upstream.calls.length = 0;
    const replacement = await replace("verified-replacement");
    expect(replacement.status(), await replacement.text()).toBe(200);
    expect(await load()).toMatchObject({ id, paused: false });
    await app.probe(page, studio, id);
    await app.probe(page, studio, anonymousId);
    expect(
      app.upstream.calls.some(
        ({ authorization }) => authorization === "Bearer verified-replacement",
      ),
    ).toBe(true);
    expect(
      app.upstream.calls.some(
        ({ authorization }) => authorization === undefined,
      ),
    ).toBe(true);
    expect(
      app.upstream.calls.some(
        ({ authorization }) => authorization === "Bearer Unattributed service",
      ),
    ).toBe(false);
  } finally {
    await app.close();
  }
});

test("catalog-backed static repair verifies only the provider's safe credential check", async ({
  browser,
  page,
  installation,
}) => {
  test.setTimeout(60_000);
  const upstream = await notionFixture();
  const app = await botInstallation(
    installation,
    undefined,
    undefined,
    new URL(upstream.endpoint).origin,
  );
  const context = await browser.newContext();
  try {
    await app.claim(page);
    const studio = await createSharedWorkspace(page, "OpenAPI Studio");
    const member = await context.newPage();
    await app.invite(page, member, studio, friend, "Workspace Admin");
    const headers = { Origin: installation.url, "X-Patchbay-Request": "1" };
    const root = `${installation.url}/api${studio}`;
    async function connectNotion(
      name: string,
      secret: string,
      teamResource?: string,
    ) {
      await member.goto(
        `${installation.url}${studio}/connections/new/app?origin=bundled&provider=notion&setup=internal-rest`,
      );
      await expect(member.getByLabel("Integration token")).toBeVisible();
      await member.getByLabel("Connection name").fill(name);
      await member.getByLabel("Integration token").fill(secret);
      if (teamResource) {
        const attestation = member.getByLabel(
          "Confirm independent team control for this resource",
        );
        await expect(attestation).toBeVisible();
        await attestation.fill(teamResource);
      }
      await member
        .getByRole("button", { name: "Continue", exact: true })
        .click();
      if (teamResource) {
        await expect(
          member.getByText(teamResource, { exact: false }),
        ).toBeVisible();
        await member.route("**/_serverFn/**", (route) => {
          const postData = route.request().postData();
          if (postData?.includes(secret)) {
            return route.continue({
              postData: postData.replace(secret, replacementToken),
            });
          }
          return route.continue();
        });
        await member
          .getByRole("button", { name: "Add connection", exact: true })
          .click();
        await expect(member.getByRole("alert")).toContainText(
          "Creation differs from the reviewed revision",
        );
        await member.unroute("**/_serverFn/**");
      }
      await member
        .getByRole("button", { name: "Add connection", exact: true })
        .click();
      await expect(
        member.getByRole("heading", { name, exact: true }),
      ).toBeVisible();
      return new URL(member.url()).pathname.split("/").at(-1);
    }
    const personalGrant = await connectNotion(
      "Member integration",
      privateToken,
    );
    const teamGrant = await connectNotion(
      "Team integration",
      workToken,
      "Studio approved pages",
    );
    const other = await member.request.post(`${root}/connections`, {
      headers,
      data: {
        name: "Custom OpenAPI",
        providerName: "Custom OpenAPI",
        adapter: "openapi",
        endpoint: "https://api.notion.com/v1",
        protocolVersion: "2026-07-28",
        network: "public",
        allowPlaintextCredentials: false,
        credential: { type: "bearer", secret: workToken },
      },
    });
    expect(other.status(), await other.text()).toBe(201);
    const { id: otherId } = await other.json();
    expect(upstream.requests).toEqual([]);
    const { members } = await (
      await page.request.get(`${root}/members`)
    ).json();
    const departing = members.find(
      (entry: { name: string }) => entry.name === friend.login,
    );
    const removed = await page.request.delete(
      `${root}/members/${departing.id}`,
      { headers, data: {} },
    );
    expect(removed.status(), await removed.text()).toBe(200);
    async function load(id?: string) {
      const response = await page.request.get(`${root}/connections/${id}`);
      expect(response.status(), await response.text()).toBe(200);
      return response.json();
    }
    async function replace(id: string | undefined, secret: string) {
      const {
        revision,
        name,
        providerName,
        endpoint,
        adapter,
        securityScheme,
        securitySelections,
        network,
        protocolVersion,
        allowPlaintextCredentials,
      } = await load(id);
      return page.request.patch(`${root}/connections/${id}`, {
        headers,
        data: {
          revision,
          name,
          providerName,
          endpoint,
          adapter,
          securityScheme,
          securitySelections,
          network,
          protocolVersion,
          allowPlaintextCredentials,
          credential: { type: "bearer", secret },
        },
      });
    }
    expect(await load(personalGrant)).toMatchObject({ paused: true });
    expect(await load(teamGrant)).toMatchObject({ paused: false });
    const unavailable = await replace(otherId, replacementToken);
    expect(await unavailable.json()).toMatchObject({
      error: { code: "WORKSPACE_REPAIR_UNVERIFIABLE" },
    });
    expect(await load(otherId)).toMatchObject({ paused: true });
    expect(upstream.requests).toEqual([]);

    const invalid = await replace(personalGrant, "invalid-repair-token");
    expect(invalid.ok()).toBe(false);
    expect(await load(personalGrant)).toMatchObject({ paused: true });
    upstream.controls.body = {
      object: "user",
      type: "person",
      id: "8f68c5b7-6b76-4df4-8a77-bb31ab31b530",
    };
    const uncertain = await replace(personalGrant, replacementToken);
    expect(await uncertain.json()).toMatchObject({
      error: { code: "WORKSPACE_REPAIR_UNVERIFIABLE" },
    });
    expect(await load(personalGrant)).toMatchObject({ paused: true });
    upstream.controls.body = null;
    const verified = await replace(personalGrant, replacementToken);
    expect(verified.status(), await verified.text()).toBe(200);
    expect(await load(personalGrant)).toMatchObject({
      id: personalGrant,
      paused: false,
    });
    expect(
      upstream.requests.map(({ method, url, headers, body }) => ({
        method,
        url,
        authorization: headers.authorization,
        version: headers["notion-version"],
        body,
      })),
    ).toEqual(
      ["invalid-repair-token", replacementToken, replacementToken].map(
        (secret) => ({
          method: "GET",
          url: "/v1/users/me",
          authorization: `Bearer ${secret}`,
          version: "2026-03-11",
          body: "",
        }),
      ),
    );
  } finally {
    await context.close();
    await app.close();
    await upstream.close();
  }
});
