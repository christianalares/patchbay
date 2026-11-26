import { join } from "node:path";
import type { Page, Route } from "@playwright/test";
import Database from "better-sqlite3";
import { friend } from "./github-fixture.js";
import { type createInstallation, expect, test } from "./installation.js";
import {
  assertToolDenied,
  connectMcp,
  createGrantStudio,
  delegate,
  findTool,
  personalClient,
  personalInstallation,
} from "./personal-mcp-fixture.js";

async function refreshTools(page: Page, details: string) {
  await page.goto(details);
  await page.getByRole("button", { name: "Refresh tools" }).click();
  await expect(page.getByRole("status")).toContainText("Tools refreshed");
}

async function openInvitation(page: Page, email: string, role: string) {
  await page.getByRole("link", { name: "Invite member" }).click();
  await page.getByLabel("Recipient email").fill(email);
  await page.getByRole("radio", { name: role, exact: true }).check();
}

async function issueInvitation(page: Page) {
  await page.getByRole("button", { name: "Create invitation" }).click();
  const link = page.getByRole("textbox", { name: "Invitation link" });
  await expect(link).toHaveValue(/\/invitations\/[0-9a-f-]{36}$/);
  return link.inputValue();
}

async function confirmInvitation(page: Page, url: string, login: string) {
  await page.goto(url);
  await page.getByRole("button", { name: "Continue with GitHub" }).click();
  await expect(page.getByText(`@${login}`, { exact: true })).toBeVisible();
}

async function chooseGrant(page: Page, name: string, mode: string) {
  const connection = page.getByRole("checkbox", { name, exact: true });
  await expect(connection).toBeVisible();
  await connection.check();
  const grant = page.getByRole("group", { name: `${name} access` });
  await grant.getByRole("radio", { name: mode, exact: true }).check();
  return grant;
}

function invitationWrite(page: Page) {
  return page.waitForResponse((response) => {
    return (
      response.request().method() === "POST" &&
      response.url().includes("/_serverFn/")
    );
  });
}

async function expectInvitationRejected(page: Page, origin: string) {
  const response = invitationWrite(page);
  await page.getByRole("button", { name: "Accept invitation" }).click();
  expect((await response).status()).toBe(404);
  await expect(
    page.getByRole("heading", { name: "Invitation unavailable" }),
  ).toBeVisible();
  await page.goto(`${origin}/workspaces`);
  await expect(
    page.getByRole("heading", { name: "Personal Workspace" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Grant Studio", exact: true }),
  ).toHaveCount(0);
}

async function expectNoInitialGrant(
  owner: Page,
  recipient: Page,
  workspace: string,
  connectionId: string,
  account: typeof friend,
) {
  await owner.goto(workspace);
  await openInvitation(owner, account.email, "Workspace Member");
  await confirmInvitation(
    recipient,
    await issueInvitation(owner),
    account.login,
  );
  await recipient.getByRole("button", { name: "Accept invitation" }).click();
  await expect(recipient).toHaveURL(workspace);
  await owner.goto(`${workspace}/connections/${connectionId}/access`);
  const row = owner.getByRole("row").filter({ hasText: account.email });
  await expect(row).toContainText("Workspace Member");
  await expect(row).toContainText("No grant");
}

test("a sibling sign-in cannot issue an invitation from the previous User's draft", async ({
  installation,
  page,
  context,
}) => {
  test.setTimeout(60_000);
  const { url: origin } = installation;
  const app = await personalInstallation(installation);
  try {
    await app.claim(page);
    const studio = await createGrantStudio(page);
    const workspace = origin + studio;
    await app.connect(page, studio, "Studio MCP", "studio");
    await openInvitation(page, friend.email, "Workspace Admin");
    const adminInvite = await issueInvitation(page);

    await page.goto(workspace);
    await openInvitation(
      page,
      "previous-control@example.test",
      "Workspace Member",
    );
    await chooseGrant(page, "Studio MCP", "All tools");
    await issueInvitation(page);

    await page.goto(workspace);
    await openInvitation(
      page,
      "previous-draft@example.test",
      "Workspace Member",
    );
    await chooseGrant(page, "Studio MCP", "All tools");
    const draft = page.getByLabel("Recipient email");
    const signedOut = await context.request.post(
      `${origin}/api/identity/logout`,
      {
        headers: app.headers,
        data: {},
      },
    );
    expect(signedOut.status()).toBe(200);

    const sibling = await context.newPage();
    app.github.select(friend);
    await confirmInvitation(sibling, adminInvite, friend.login);
    await sibling.getByRole("button", { name: "Accept invitation" }).click();
    await expect(sibling).toHaveURL(workspace);
    await expect(
      sibling.getByText("Workspace Admin", { exact: true }),
    ).toBeVisible();
    await openInvitation(
      sibling,
      "current-draft@example.test",
      "Workspace Member",
    );
    await chooseGrant(sibling, "Studio MCP", "All tools");
    await issueInvitation(sibling);

    await expect(draft).toHaveValue("previous-draft@example.test");
    const response = invitationWrite(page);
    await page.getByRole("button", { name: "Create invitation" }).click();
    const rejected = await response;
    expect(rejected.status()).toBe(409);
    expect(await rejected.text()).toContain("WORKSPACE_SESSION_CHANGED");
    await expect(
      page.getByRole("textbox", { name: "Invitation link" }),
    ).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test("an invitation can grant 51 observed tools in one submission", async ({
  installation,
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const { url: origin } = installation;
  const app = await personalInstallation(installation);
  const recipientContext = await browser.newContext();
  try {
    await app.claim(page);
    const studio = await createGrantStudio(page);
    const workspace = origin + studio;
    const shared = await app.connect(page, studio, "Studio MCP", "studio");
    const other = await app.connect(page, studio, "Other MCP", "other");
    const details = `${workspace}/connections/${shared.connectionId}`;
    const names = Array.from(
      { length: 51 },
      (_, index) => `studio-tool-${index + 1}`,
    );
    app.upstream.controls.tools = names.map((name) => ({
      name,
      inputSchema: { type: "object" },
    }));
    await refreshTools(page, details);
    await refreshTools(page, `${workspace}/connections/${other.connectionId}`);
    await page.goto(workspace);
    await openInvitation(page, friend.email, "Workspace Member");
    const grant = await chooseGrant(page, "Studio MCP", "Selected tools");
    for (const name of names) {
      await grant.getByRole("checkbox", { name, exact: true }).check();
    }

    const otherGrant = await chooseGrant(page, "Other MCP", "Selected tools");
    for (const name of names) {
      await otherGrant.getByRole("checkbox", { name, exact: true }).check();
    }
    const oversized = invitationWrite(page);
    await page.getByRole("button", { name: "Create invitation" }).click();
    const rejected = await oversized;
    expect(rejected.status()).toBe(413);
    await expect(page.getByRole("alert")).toContainText(
      "Select fewer tools or Connections and try again.",
    );
    await expect(page.getByLabel("Recipient email")).toHaveValue(friend.email);
    await expect(grant.getByRole("checkbox", { checked: true })).toHaveCount(
      51,
    );
    await expect(
      otherGrant.getByRole("checkbox", { checked: true }),
    ).toHaveCount(51);
    await page
      .getByRole("checkbox", { name: "Other MCP", exact: true })
      .uncheck();
    const creation = invitationWrite(page);
    const invitation = await issueInvitation(page);
    expect((await creation).status()).toBe(200);

    const recipient = await recipientContext.newPage();
    await app.github.intercept(recipientContext);
    app.github.select(friend);
    await confirmInvitation(recipient, invitation, friend.login);
    await recipient.getByRole("button", { name: "Accept invitation" }).click();
    await expect(recipient).toHaveURL(workspace);
    await page.goto(`${details}/access`);
    const row = page.getByRole("row").filter({ hasText: friend.email });
    await expect(row).toContainText("Selected tools");
    await expect(
      row.getByRole("cell", { name: "51", exact: true }),
    ).toBeVisible();
  } finally {
    await recipientContext.close();
    await app.close();
  }
});

test("a grantless invitation stays usable when the Connection picker cannot load", async ({
  installation,
  page,
}) => {
  test.setTimeout(60_000);
  const { url: origin } = installation;
  const app = await personalInstallation(installation);
  try {
    await app.claim(page);
    const studio = await createGrantStudio(page);
    const shared = await app.connect(
      page,
      studio,
      "Picker fixture MCP",
      "picker",
    );
    const workspace = origin + studio;

    const loadConnections = page.waitForResponse(async (response) => {
      return (
        response.request().method() === "GET" &&
        response.url().includes("/_serverFn/") &&
        (await response.text()).includes("Picker fixture MCP")
      );
    });
    await page.getByRole("link", { name: "Connections", exact: true }).click();
    const listPath = new URL((await loadConnections).url()).pathname;
    await page.goto(workspace);
    let failures = 0;
    const failConnections = (route: Route) => {
      const request = route.request();
      if (
        request.method() === "GET" &&
        new URL(request.url()).pathname === listPath
      ) {
        failures++;
        return route.abort("failed");
      }
      return route.continue();
    };
    await page.route("**/_serverFn/**", failConnections);
    await page.getByRole("link", { name: "Invite member" }).click();
    const retry = page.getByRole("button", {
      name: "Retry loading Connections",
    });
    await expect(retry).toBeVisible();
    expect(failures).toBeGreaterThan(0);
    const drafts = page.getByLabel("Recipient email");
    await drafts.fill(friend.email);
    const beforeRetry = failures;
    await retry.click();
    await expect.poll(() => failures).toBeGreaterThan(beforeRetry);
    await expect(drafts).toHaveValue(friend.email);
    await expect(retry).toBeVisible();
    await issueInvitation(page);

    await page.unroute("**/_serverFn/**", failConnections);
    await page.goto(workspace);
    await openInvitation(page, "with-grants@example.test", "Workspace Member");
    await chooseGrant(page, "Picker fixture MCP", "All tools");
    await page.route("**/_serverFn/**", failConnections);
    await page.evaluate(() =>
      window.dispatchEvent(new Event("visibilitychange")),
    );
    await expect(retry).toBeVisible();
    await expect(drafts).toHaveValue("with-grants@example.test");
    await expect(
      page.getByRole("checkbox", { name: "Picker fixture MCP" }),
    ).toBeChecked();
    const creation = invitationWrite(page);
    await issueInvitation(page);
    expect((await creation).request().postData()).toContain(
      shared.connectionId,
    );
  } finally {
    await app.close();
  }
});

test("acceptance applies initial Connection Grants to an existing human client", async ({
  installation,
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const { url: origin } = installation;
  const resource = `${origin}/mcp`;
  const app = await personalInstallation(installation);
  const recipientContext = await browser.newContext();
  const client = await personalClient(origin, "Existing recipient MCP client");
  try {
    await app.claim(page);
    const personal = new URL(page.url()).pathname;
    const privateConnection = await app.connect(
      page,
      personal,
      "Private operator MCP",
      "operator",
    );
    const studio = await createGrantStudio(page);
    app.upstream.controls.tools = [
      { name: "search", inputSchema: { type: "object" } },
      { name: "send", inputSchema: { type: "object" } },
    ];
    const selected = await app.connect(
      page,
      studio,
      "Shared selected",
      "selected",
    );
    const reader = await app.connect(page, studio, "Shared reader", "reader");
    const all = await app.connect(page, studio, "Shared all", "all");
    const omitted = await app.connect(
      page,
      studio,
      "Shared omitted",
      "omitted",
    );
    const selectedDetails = `${origin}${studio}/connections/${selected.connectionId}`;
    await refreshTools(page, selectedDetails);
    await refreshTools(
      page,
      `${origin}${studio}/connections/${reader.connectionId}`,
    );
    await page.getByRole("link", { name: "Tools", exact: true }).click();
    await page.getByRole("link", { name: "Review search" }).click();
    await page.getByRole("combobox", { name: "Reviewed effect" }).click();
    await page.getByRole("option", { name: "Read-only", exact: true }).click();
    await page.getByRole("button", { name: "Save classification" }).click();
    await expect(
      page.locator("[data-slot=badge]").getByText("Read-only", {
        exact: true,
      }),
    ).toBeVisible();

    const recipient = await recipientContext.newPage();
    await app.github.intercept(recipientContext);
    app.github.select(friend);
    const tokens = await delegate(recipient, client, resource, true);
    const mcp = await connectMcp(resource, tokens.access_token);
    try {
      const search = () =>
        mcp.callTool({ name: "patchbay.search", arguments: {} });
      app.upstream.calls.length = 0;
      expect((await search()).structuredContent).toEqual({ items: [] });
      expect(app.upstream.calls).toEqual([]);

      await page.goto(`${origin}${studio}`);
      await openInvitation(page, friend.email, "Workspace Admin");
      await expect(
        page.getByRole("checkbox", { name: "Private operator MCP" }),
      ).toHaveCount(0);
      const selection = await chooseGrant(
        page,
        "Shared selected",
        "Selected tools",
      );
      await selection
        .getByRole("checkbox", { name: "search", exact: true })
        .check();
      await chooseGrant(page, "Shared reader", "Read-only");
      await chooseGrant(page, "Shared all", "All tools");
      const creation = invitationWrite(page);
      const invitation = await issueInvitation(page);
      const issued = await creation;
      const body = issued.request().postData() ?? "";
      expect(body).toContain(all.connectionId);
      const crossWorkspace = await page.request.post(issued.url(), {
        headers: { ...app.headers, "X-TSR-ServerFn": "true" },
        data: body.replace(all.connectionId, privateConnection.connectionId),
      });
      expect(crossWorkspace.status()).toBe(409);
      expect(await crossWorkspace.text()).toContain("TOOL_POLICY_CHANGED");

      await confirmInvitation(recipient, invitation, friend.login);
      expect((await search()).structuredContent).toEqual({ items: [] });
      expect(app.upstream.calls).toEqual([]);
      await recipient
        .getByRole("button", { name: "Accept invitation" })
        .click();
      await expect(recipient).toHaveURL(`${origin}${studio}`);
      await expect(
        recipient.getByText("Workspace Admin", { exact: true }),
      ).toBeVisible();

      const found = await search();
      expect(found.structuredContent).toMatchObject({
        items: expect.arrayContaining([
          expect.objectContaining({
            connectionId: selected.connectionId,
            toolName: "search",
          }),
          expect.objectContaining({
            connectionId: reader.connectionId,
            toolName: "search",
          }),
          expect.objectContaining({
            connectionId: all.connectionId,
            toolName: "search",
          }),
          expect.objectContaining({
            connectionId: all.connectionId,
            toolName: "send",
          }),
        ]),
      });
      const contents = found.structuredContent;
      expect(
        typeof contents === "object" &&
          contents !== null &&
          "items" in contents &&
          contents.items,
      ).toHaveLength(4);
      const target = await findTool(mcp, selected.connectionId, "search");
      const result = await mcp.callTool({
        name: "patchbay.call",
        arguments: { ...target, arguments: {} },
      });
      expect(result.content).toEqual([
        { type: "text", text: "Selected account result" },
      ]);
      expect(
        app.upstream.calls.filter(({ method }) => method === "tools/call"),
      ).toEqual([
        expect.objectContaining({ authorization: "Bearer selected" }),
      ]);
      expect(
        app.upstream.calls.some(
          ({ authorization }) => authorization === "Bearer omitted",
        ),
      ).toBe(false);
      await page.goto(`${selectedDetails}/access`);
      const selectedRow = page
        .getByRole("row")
        .filter({ hasText: friend.email });
      await expect(selectedRow).toContainText("Selected tools");
      await page.goto(
        `${origin}${studio}/connections/${omitted.connectionId}/access`,
      );
      await expect(
        page.getByRole("row").filter({ hasText: friend.email }),
      ).toContainText("No grant");

      await page.goto(`${selectedDetails}/access`);
      await selectedRow.getByRole("button", { name: "Edit grant" }).click();
      await page.getByRole("button", { name: "Remove grant" }).click();
      await expect(selectedRow).toContainText("No grant");
      app.upstream.calls.length = 0;
      await assertToolDenied(mcp, target);
      expect(app.upstream.calls).toEqual([]);
    } finally {
      await mcp.close();
    }
  } finally {
    await client.close();
    await recipientContext.close();
    await app.close();
  }
});

for (const change of ["tool is reobserved", "Connection is deleted"] as const) {
  test(`acceptance rejects initial grants when the ${change} after verification`, async ({
    installation,
    page,
    browser,
  }) => {
    test.setTimeout(60_000);
    const { url: origin } = installation;
    const app = await personalInstallation(installation);
    const recipientContext = await browser.newContext();
    try {
      await app.claim(page);
      const studio = await createGrantStudio(page);
      const workspace = `${origin}${studio}`;
      const current = await app.connect(
        page,
        studio,
        "Current Connection",
        "current",
      );
      const stale = await app.connect(
        page,
        studio,
        "Stale Connection",
        "stale",
      );
      const details = `${workspace}/connections/${stale.connectionId}`;
      const original = { name: "search", inputSchema: { type: "object" } };
      app.upstream.controls.tools = [original];
      await refreshTools(page, details);

      await page.goto(workspace);
      await openInvitation(page, friend.email, "Workspace Member");
      await chooseGrant(page, "Current Connection", "All tools");
      const selection = await chooseGrant(
        page,
        "Stale Connection",
        "Selected tools",
      );
      await selection
        .getByRole("checkbox", { name: "search", exact: true })
        .check();
      const invite = await issueInvitation(page);

      const recipient = await recipientContext.newPage();
      await app.github.intercept(recipientContext);
      app.github.select(friend);
      await confirmInvitation(recipient, invite, friend.login);
      if (change === "tool is reobserved") {
        app.upstream.controls.tools = [
          { ...original, description: "Changed tool definition" },
        ];
        await refreshTools(page, details);
        app.upstream.controls.tools = [original];
        await refreshTools(page, details);
      } else {
        const deleted = await page.request.delete(stale.url, {
          headers: app.headers,
          data: { revision: stale.revision },
        });
        expect(deleted.status(), await deleted.text()).toBe(200);
      }

      await expectInvitationRejected(recipient, origin);
      await expectNoInitialGrant(
        page,
        recipient,
        workspace,
        current.connectionId,
        friend,
      );
    } finally {
      await recipientContext.close();
      await app.close();
    }
  });
}

function stageInviterRole(
  installation: Awaited<ReturnType<typeof createInstallation>>,
  workspacePath: string,
  role: "admin" | "member",
) {
  // Role editing is outside this slice. Stage the role in the stopped fixture
  // and verify it after restart through the same dashboard the inviter uses.
  const db = new Database(join(installation.dataDir, "patchbay.sqlite"), {
    fileMustExist: true,
  });
  try {
    const result = db
      .prepare(`
      UPDATE collaborative_member SET role = ?
      WHERE organization_id = (SELECT organization_id FROM workspace WHERE id = ?)
        AND user_id = (SELECT user_id FROM collaborative_account WHERE provider_id = 'github' AND account_id = ?)
    `)
      .run(role, workspacePath.split("/").at(-1), String(friend.id));
    expect(result.changes).toBe(1);
  } finally {
    db.close();
  }
}

for (const scenario of [
  {
    stale: "the inviter can no longer assign the proposed role",
    priorRole: "Workspace Owner",
    proposedRole: "Workspace Admin",
    currentRole: "admin",
    currentRoleLabel: "Workspace Admin",
  },
  {
    stale: "the inviter loses grant authority",
    priorRole: "Workspace Admin",
    proposedRole: "Workspace Member",
    currentRole: "member",
    currentRoleLabel: "Workspace Member",
  },
] as const) {
  test(`acceptance rejects initial grants when ${scenario.stale}`, async ({
    installation,
    page,
    browser,
  }) => {
    test.setTimeout(60_000);
    const { url: origin } = installation;
    const app = await personalInstallation(installation);
    const inviterContext = await browser.newContext();
    const recipientContext = await browser.newContext();
    const account = {
      id: 789,
      login: "recipient",
      email: "recipient@example.test",
    };
    try {
      await app.claim(page);
      const studio = await createGrantStudio(page);
      const workspace = `${origin}${studio}`;
      const shared = await app.connect(page, studio, "Studio MCP", "studio");
      await openInvitation(page, friend.email, scenario.priorRole);
      const inviter = await inviterContext.newPage();
      await app.github.intercept(inviterContext);
      app.github.select(friend);
      await confirmInvitation(
        inviter,
        await issueInvitation(page),
        friend.login,
      );
      await inviter.getByRole("button", { name: "Accept invitation" }).click();
      await expect(inviter).toHaveURL(workspace);

      await openInvitation(inviter, account.email, scenario.proposedRole);
      await chooseGrant(inviter, "Studio MCP", "All tools");
      const invitation = await issueInvitation(inviter);
      const recipient = await recipientContext.newPage();
      await app.github.intercept(recipientContext);
      app.github.select(account);
      await confirmInvitation(recipient, invitation, account.login);

      await app.restart(() =>
        stageInviterRole(installation, studio, scenario.currentRole),
      );
      await inviter.goto(workspace);
      await expect(
        inviter.getByText(scenario.currentRoleLabel, { exact: true }),
      ).toBeVisible();
      await expectInvitationRejected(recipient, origin);
      await expectNoInitialGrant(
        page,
        recipient,
        workspace,
        shared.connectionId,
        account,
      );
    } finally {
      await recipientContext.close();
      await inviterContext.close();
      await app.close();
    }
  });
}
