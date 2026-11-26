import type { Client } from "@modelcontextprotocol/client";
import type { Locator, Page } from "@playwright/test";
import { friend } from "./github-fixture.js";
import { expect, test } from "./installation.js";
import {
  assertToolDenied,
  connectMcp,
  createGrantStudio,
  delegate,
  findOnlyTool,
  findTool,
  joinGrantStudio,
  personalClient,
  personalInstallation,
} from "./personal-mcp-fixture.js";

async function openWorkspaceAccess(page: Page, label: string) {
  await page.getByRole("link", { name: "Clients", exact: true }).click();
  const row = page.getByRole("row").filter({ hasText: label });
  const access = row.getByRole("button", { name: "Workspace access" });
  await expect(access).toBeVisible();
  if ((await access.getAttribute("aria-expanded")) !== "true") {
    await access.click();
  }
  return row;
}

function workspaceCheckbox(row: Locator, name: string) {
  return row.getByRole("checkbox", { name, exact: true });
}

function workspaceId(path: string) {
  const id = path.split("/").at(-1);
  if (!id) {
    throw new Error("Expected a Workspace route.");
  }
  return id;
}

const automaticInclusion = "Include newly joined Shared Workspaces";

async function setFriendGrant(page: Page, access: string, enabled: boolean) {
  await page.goto(access);
  const row = page.getByRole("row").filter({ hasText: friend.email });
  await row.getByRole("button", { name: "Edit grant" }).click();
  if (enabled) {
    await page.getByRole("radio", { name: "All tools", exact: true }).check();
    await page.getByRole("button", { name: "Save grant" }).click();
  } else {
    await page.getByRole("button", { name: "Remove grant" }).click();
  }
  await expect(
    row.getByText(enabled ? "All tools" : "No grant", { exact: true }),
  ).toBeVisible();
}

function searchConnection(client: Client, connectionId: string) {
  return client.callTool({
    name: "patchbay.search",
    arguments: { connectionId },
  });
}

function invokeSearch(
  client: Client,
  target: Awaited<ReturnType<typeof findTool>>,
) {
  return client.callTool({
    name: "patchbay.call",
    arguments: { ...target, arguments: { query: "invoice" } },
  });
}

async function expectSearchResult(
  client: Client,
  target: Awaited<ReturnType<typeof findTool>>,
) {
  const result = await invokeSearch(client, target);
  expect(result.content).toEqual([
    { type: "text", text: "Selected account result" },
  ]);
}

test("a User can exclude and re-enable Personal for one of two authorized clients", async ({
  installation,
  page,
}) => {
  test.setTimeout(60_000);
  const { url: origin } = installation;
  const resource = `${origin}/mcp`;
  const app = await personalInstallation(installation);
  const laptop = await personalClient(origin, "Fixture Laptop");
  const tablet = await personalClient(origin, "Fixture Tablet");
  try {
    await app.claim(page);
    const own = await app.connect(
      page,
      new URL(page.url()).pathname,
      "Operator MCP",
      "personal-canary",
    );
    const laptopTokens = await delegate(page, laptop, resource);
    const tabletTokens = await delegate(page, tablet, resource);
    const first = await connectMcp(resource, laptopTokens.access_token);
    const second = await connectMcp(resource, tabletTokens.access_token);
    try {
      const target = await findOnlyTool(first, own);
      await page.goto(`${origin}/workspaces`);
      const access = await openWorkspaceAccess(page, "Fixture Laptop");
      const personal = workspaceCheckbox(access, "Personal Workspace");
      await expect(personal).toBeChecked();
      await personal.click();
      await expect(personal).not.toBeChecked();
      app.upstream.calls.length = 0;
      expect(
        (await first.callTool({ name: "patchbay.search", arguments: {} }))
          .structuredContent,
      ).toMatchObject({ items: [] });
      await expect(
        searchConnection(first, own.connectionId),
      ).rejects.toMatchObject({
        data: { code: "TOOL_UNAVAILABLE" },
      });
      await assertToolDenied(first, target);
      expect(app.upstream.calls).toEqual([]);

      await findOnlyTool(second, own);
      await expectSearchResult(second, target);

      await app.restart();
      await page.reload();
      const restored = await openWorkspaceAccess(page, "Fixture Laptop");
      const savedPersonal = workspaceCheckbox(restored, "Personal Workspace");
      await expect(savedPersonal).not.toBeChecked();
      await assertToolDenied(first, target);
      await savedPersonal.click();
      await expect(savedPersonal).toBeChecked();
      await expectSearchResult(first, target);
      expect(laptop.callbacks).toHaveLength(1);
      expect(tablet.callbacks).toHaveLength(1);
    } finally {
      await first.close();
      await second.close();
    }
  } finally {
    await laptop.close();
    await tablet.close();
    await app.close();
  }
});

test("per-client automatic inclusion follows new memberships and live grants", async ({
  installation,
  page,
  browser,
}) => {
  test.setTimeout(100_000);
  const { url: origin } = installation;
  const resource = `${origin}/mcp`;
  const app = await personalInstallation(installation);
  const memberContext = await browser.newContext();
  const member = await memberContext.newPage();
  const laptop = await personalClient(origin, "Following Laptop");
  const tablet = await personalClient(origin, "Manual Tablet");
  try {
    await app.claim(page);
    await app.github.intercept(memberContext);
    const current = await createGrantStudio(page, "Current Studio");
    const initial = await app.connect(
      page,
      current,
      "Current MCP",
      "current-canary",
    );
    await joinGrantStudio(
      page,
      member,
      app.github,
      friend,
      "Workspace Member",
      origin + current,
    );
    const initialAccess = `${origin}${current}/connections/${initial.connectionId}/access`;
    await setFriendGrant(page, initialAccess, true);
    await page.goto(`${origin}/workspaces`);
    const later = await createGrantStudio(page, "Future Studio");
    const added = await app.connect(page, later, "Future MCP", "future-canary");
    const addedAccess = `${origin}${later}/connections/${added.connectionId}/access`;

    const laptopTokens = await delegate(member, laptop, resource);
    const tabletTokens = await delegate(member, tablet, resource);
    const first = await connectMcp(resource, laptopTokens.access_token);
    const second = await connectMcp(resource, tabletTokens.access_token);
    try {
      const initialTool = await findOnlyTool(first, initial);
      await findOnlyTool(second, initial);
      await member.goto(origin + current);
      const following = await openWorkspaceAccess(member, "Following Laptop");
      await expect(
        workspaceCheckbox(following, automaticInclusion),
      ).toBeChecked();
      const manual = await openWorkspaceAccess(member, "Manual Tablet");
      const auto = workspaceCheckbox(manual, automaticInclusion);
      const currentStudio = workspaceCheckbox(manual, "Current Studio");
      const futureStudio = workspaceCheckbox(manual, "Future Studio");
      const personal = workspaceCheckbox(manual, "Personal Workspace");
      await expect(auto).toBeChecked();
      await personal.click();
      await expect(personal).not.toBeChecked();
      await auto.click();
      await expect(auto).not.toBeChecked();
      await expect(personal).not.toBeChecked();
      await expect(currentStudio).toBeChecked();
      await expect(futureStudio).toHaveCount(0);
      await expectSearchResult(second, initialTool);

      app.upstream.calls.length = 0;
      await expect(
        searchConnection(first, added.connectionId),
      ).rejects.toMatchObject({
        data: { code: "TOOL_UNAVAILABLE" },
      });
      expect(app.upstream.calls).toEqual([]);
      await joinGrantStudio(
        page,
        member,
        app.github,
        friend,
        "Workspace Member",
        origin + later,
      );
      const followingAfterJoin = await openWorkspaceAccess(
        member,
        "Following Laptop",
      );
      await expect(
        workspaceCheckbox(followingAfterJoin, "Future Studio"),
      ).toBeChecked();
      await openWorkspaceAccess(member, "Manual Tablet");
      await expect(futureStudio).not.toBeChecked();
      await expect(currentStudio).toBeChecked();
      await expect(
        searchConnection(first, added.connectionId),
      ).rejects.toMatchObject({
        data: { code: "TOOL_UNAVAILABLE" },
      });
      expect(app.upstream.calls).toEqual([]);

      await setFriendGrant(page, addedAccess, true);
      const addedTool = await findTool(first, added.connectionId, "search");
      await expectSearchResult(first, addedTool);
      app.upstream.calls.length = 0;
      await findOnlyTool(second, initial);
      expect(app.upstream.calls.length).toBeGreaterThan(0);
      expect(
        app.upstream.calls.every(
          ({ authorization }) => authorization === "Bearer current-canary",
        ),
      ).toBe(true);
      app.upstream.calls.length = 0;
      await assertToolDenied(second, addedTool);
      await expect(
        searchConnection(second, added.connectionId),
      ).rejects.toMatchObject({
        data: { code: "TOOL_UNAVAILABLE" },
      });
      expect(app.upstream.calls).toEqual([]);

      await app.restart();
      await member.reload();
      await openWorkspaceAccess(member, "Manual Tablet");
      await expect(auto).not.toBeChecked();
      await expect(futureStudio).not.toBeChecked();
      await assertToolDenied(second, addedTool);
      await auto.click();
      await expect(auto).toBeChecked();
      await expect(futureStudio).not.toBeChecked();
      await expect(currentStudio).toBeChecked();
      await futureStudio.click();
      await expect(futureStudio).toBeChecked();
      await expectSearchResult(second, addedTool);

      await setFriendGrant(page, addedAccess, false);
      app.upstream.calls.length = 0;
      await assertToolDenied(first, addedTool);
      await assertToolDenied(second, addedTool);
      await expect(
        searchConnection(first, added.connectionId),
      ).rejects.toMatchObject({
        data: { code: "TOOL_UNAVAILABLE" },
      });
      expect(app.upstream.calls).toEqual([]);
      await setFriendGrant(page, addedAccess, true);

      const laptopAccess = await openWorkspaceAccess(
        member,
        "Following Laptop",
      );
      const laptopFuture = workspaceCheckbox(laptopAccess, "Future Studio");
      app.upstream.calls.length = 0;
      // Hold adapter preparation after the candidate tool and its arguments are validated.
      app.upstream.controls.holdDiscoverNumber = 2;
      const pending = invokeSearch(first, addedTool).then(
        (result) => ({ result }),
        (error: unknown) => ({ error }),
      );
      await expect
        .poll(
          () =>
            app.upstream.calls.filter(
              ({ method }) => method === "server/discover",
            ).length,
        )
        .toBe(2);
      await laptopFuture.click();
      await expect(laptopFuture).not.toBeChecked();
      delete app.upstream.controls.holdDiscoverNumber;
      app.upstream.release();
      expect(await pending).toMatchObject({
        error: { data: { code: "TOOL_UNAVAILABLE" } },
      });
      expect(
        app.upstream.calls.filter(({ method }) => method === "tools/call"),
      ).toEqual([]);
      app.upstream.calls.length = 0;
      await assertToolDenied(first, addedTool);
      expect(app.upstream.calls).toEqual([]);
      await expectSearchResult(second, addedTool);

      await page.goto(origin + later);
      await page.getByLabel("Workspace name").fill("Renamed Studio");
      await page.getByRole("button", { name: "Save Workspace name" }).click();
      await expect(
        page.getByRole("heading", { name: "Renamed Studio", exact: true }),
      ).toBeVisible();
      await member.reload();
      const renamedAccess = await openWorkspaceAccess(
        member,
        "Following Laptop",
      );
      const renamedStudio = workspaceCheckbox(renamedAccess, "Renamed Studio");
      await expect(renamedStudio).not.toBeChecked();
      await assertToolDenied(first, addedTool);
      await renamedStudio.click();
      await expect(renamedStudio).toBeChecked();
      await expectSearchResult(first, addedTool);
      expect(laptop.callbacks).toHaveLength(1);
      expect(tablet.callbacks).toHaveLength(1);
    } finally {
      app.upstream.release();
      await first.close();
      await second.close();
    }
  } finally {
    await laptop.close();
    await tablet.close();
    await memberContext.close();
    await app.close();
  }
});

test("a retained human authorization upgrades with existing access and request-bound settings", async ({
  installation,
  page,
  browser,
}) => {
  const launcher = process.env.PATCHBAY_PRE_CLIENT_WORKSPACE_ACCESS_LAUNCHER;
  test.skip(
    !launcher,
    "Requires the retained launcher preceding Workspace access settings.",
  );
  if (!launcher) {
    return;
  }
  test.setTimeout(90_000);
  const { url: origin } = installation;
  const resource = `${origin}/mcp`;
  const app = await personalInstallation(installation, { launcher });
  const memberContext = await browser.newContext();
  const member = await memberContext.newPage();
  const registration = await personalClient(origin, "Retained Client");
  try {
    await app.claim(page);
    const operatorPersonalId = workspaceId(new URL(page.url()).pathname);
    await app.github.intercept(memberContext);
    const studio = await createGrantStudio(page, "Retained Studio");
    const shared = await app.connect(
      page,
      studio,
      "Retained Shared MCP",
      "retained-shared",
    );
    await joinGrantStudio(
      page,
      member,
      app.github,
      friend,
      "Workspace Member",
      origin + studio,
    );
    await setFriendGrant(
      page,
      `${origin}${studio}/connections/${shared.connectionId}/access`,
      true,
    );
    await member.goto(`${origin}/workspaces`);
    await expect(
      member.getByRole("heading", { name: "Personal Workspace" }),
    ).toBeVisible();
    const memberPersonal = new URL(member.url()).pathname;
    const personal = await app.connect(
      member,
      memberPersonal,
      "Retained Personal MCP",
      "retained-personal",
    );
    const { access_token: token } = await delegate(
      member,
      registration,
      resource,
    );
    const mcp = await connectMcp(resource, token);
    try {
      const personalTool = await findTool(mcp, personal.connectionId, "search");
      const sharedTool = await findTool(mcp, shared.connectionId, "search");
      await app.restart();

      await member.goto(origin + studio);
      const access = await openWorkspaceAccess(member, "Retained Client");
      const sharedStudio = workspaceCheckbox(access, "Retained Studio");
      await expect(workspaceCheckbox(access, automaticInclusion)).toBeChecked();
      await expect(
        workspaceCheckbox(access, "Personal Workspace"),
      ).toBeChecked();
      await expect(sharedStudio).toBeChecked();
      await expectSearchResult(mcp, personalTool);
      await expectSearchResult(mcp, sharedTool);

      const mutation = member.waitForRequest((request) => {
        return (
          request.method() === "POST" &&
          new URL(request.url()).pathname.startsWith("/_serverFn/")
        );
      });
      await sharedStudio.click();
      await expect(sharedStudio).not.toBeChecked();
      const request = await mutation;
      const payload = request.postData();
      const contentType = request.headers()["content-type"];
      if (!payload || !contentType) {
        throw new Error(
          "Expected the Client Workspace access mutation request.",
        );
      }
      const memberPersonalId = workspaceId(memberPersonal);
      const sharedId = workspaceId(studio);
      expect(payload).toContain(memberPersonalId);
      expect(payload).toContain(sharedId);
      const headers = { ...app.headers, "Content-Type": contentType };
      await assertToolDenied(mcp, sharedTool);
      await sharedStudio.click();
      await expect(sharedStudio).toBeChecked();

      const staleSession = await page.request.post(request.url(), {
        headers,
        data: payload,
      });
      expect(staleSession.status()).toBe(401);
      const wrongAuthorization = await page.request.post(request.url(), {
        headers,
        data: payload.replace(memberPersonalId, operatorPersonalId),
      });
      expect(wrongAuthorization.status()).toBe(409);
      const wrongWorkspace = await member.request.post(request.url(), {
        headers,
        data: payload.replace(sharedId, operatorPersonalId),
      });
      expect(wrongWorkspace.status()).toBe(404);
      await expectSearchResult(mcp, sharedTool);
      expect(registration.callbacks).toHaveLength(1);
    } finally {
      await mcp.close();
    }
  } finally {
    await registration.close();
    await memberContext.close();
    await app.close();
  }
});
