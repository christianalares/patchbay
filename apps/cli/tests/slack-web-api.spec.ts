import { consumerInstallation } from "./consumer-installation.js";
import { expect, test } from "./installation.js";
import { slackWebApiHarness } from "./slack-web-api.js";

test("Slack Web API offers browser-only user authorization for read access across workspaces", async ({
  installation,
}) => {
  const app = await consumerInstallation(installation);
  try {
    async function request(path: string, input?: unknown) {
      const response = await fetch(
        `${installation.url}/api/management/v1/${path}`,
        {
          method: input === undefined ? "GET" : "POST",
          headers: app.headers,
          ...(input === undefined ? {} : { body: JSON.stringify(input) }),
        },
      );
      const body = await response.json();
      expect(response.status, JSON.stringify(body)).toBe(200);
      return body;
    }
    const catalog = await request("catalog");
    const provider = catalog.providers.find(
      (item: { providerId: string }) => item.providerId === "slack",
    );
    expect(
      provider.setups.some((setup: { id: string }) => setup.id === "web-api"),
    ).toBe(true);
    const input = {
      origin: "bundled",
      providerId: "slack",
      revision: provider.revision,
      digest: provider.digest,
      setupId: "web-api",
      name: "Slack Community",
      account: "Intended community member",
      resource: "Intended community workspace",
      network: "public",
      allowPlaintextCredentials: false,
      acknowledgeStale: false,
    };
    const preview = await request("catalog/create/preview", input);
    expect(preview.resolved).toMatchObject({
      adapter: "openapi",
      endpoint: "https://slack.com/api",
      oauth: {
        issuer: "https://slack.com",
        pkceS256: true,
        clientAuthMethod: "none",
        tokenResponseProfile: "slack-user-rfc",
        authorizationEndpoint: {
          url: "https://slack.com/oauth/v2_user/authorize",
        },
        tokenEndpoint: { url: "https://slack.com/api/oauth.v2.user.access" },
        scopes: [
          "channels:read",
          "groups:read",
          "im:read",
          "mpim:read",
          "channels:history",
          "groups:history",
          "im:history",
          "mpim:history",
          "search:read",
          "users:read",
        ],
      },
    });
    expect(preview.resolved.oauth.resource).toBeUndefined();
    const saved = await request("catalog/create", {
      ...input,
      confirmation: preview.confirmation,
    });
    expect(saved.credential).toMatchObject({
      type: "oauth",
      configured: false,
    });
    const fork = await request("catalog/local/fork", {
      origin: "bundled",
      providerId: "slack",
      revision: provider.revision,
      digest: provider.digest,
    });
    const recipe = JSON.parse(fork.definitionJson).setups.find(
      (setup: { id: string }) => setup.id === "web-api",
    );
    expect(recipe.requires).toContain("oauth-slack-user-rfc-v1");
    expect(Object.keys(recipe.target.document.paths).sort()).toEqual([
      "/auth.test",
      "/conversations.history",
      "/conversations.list",
      "/conversations.replies",
      "/search.messages",
      "/users.info",
    ]);
    const guide = await request(`connections/${saved.id}/oauth/guidance`);
    expect(guide.saved.callback).toMatch(
      /\/api\/upstream\/oauth\/callback\/[a-f0-9]{64}$/,
    );
    expect(guide.saved.prompt).toContain("User Token Scopes");
    expect(guide.saved.prompt).toContain("distribution");
    expect(guide.saved.prompt).toContain("30 days");
  } finally {
    await app.server.stop();
  }
});

test("Slack user connections keep workspace grants separate across restart and refresh, including DM reads", async ({
  installation,
  page,
}) => {
  const h = await slackWebApiHarness(installation);
  let consumer: Awaited<ReturnType<typeof h.consumer>> | undefined;
  try {
    const first = await h.create("Slack community one");
    const second = await h.create("Slack community two");
    const grant = await h.authorize(first.id, "ONE");
    const authorization = new URL(grant.attempt.authorizationUrl);
    expect(authorization.searchParams.get("code_challenge_method")).toBe(
      "S256",
    );
    expect(authorization.searchParams.get("scope")).toContain("im:history");
    expect(authorization.searchParams.has("resource")).toBe(false);
    h.upstream.oauth.controls.expiresIn = 3600;
    await h.authorize(second.id, "TWO");
    consumer = await h.consumer(page, [first.id, second.id]);
    const dm = await consumer.item(first.id, "/conversations.history");
    const read = await consumer.call(dm, {
      query: { channel: "D123", limit: 1 },
    });
    expect(read.result.structuredContent.messages[0].text).toBe(
      "ONE DM content",
    );
    expect(h.upstream.calls).toHaveLength(1);
    expect(h.upstream.calls[0]).toMatchObject({
      method: "GET",
      account: "ONE",
    });
    expect(h.upstream.calls[0]?.headers.cookie).toBeUndefined();
    expect(h.upstream.calls[0]?.url).toContain("channel=D123");
    await h.restart();
    await installation.advanceClock(70_000);
    const refreshed = await consumer.call(dm, { query: { channel: "D123" } });
    expect(refreshed.result.structuredContent.messages[0].text).toBe(
      "ONE DM content",
    );
    const identity = await consumer.item(second.id, "/auth.test");
    const other = await consumer.call(identity, {});
    expect(other.result.structuredContent.team).toBe("TWO");
    const refreshes = h.upstream.oauth.traffic.filter(
      (call) => call.body.get("grant_type") === "refresh_token",
    );
    expect(refreshes).toHaveLength(1);
    expect(refreshes[0]?.body.get("refresh_token")).toContain("refresh-ONE-");
    for (const call of h.upstream.oauth.traffic.filter(
      (call) => call.path === "/token",
    )) {
      expect(call.body.get("client_id")).toBe("shared-client");
      expect(call.body.has("client_secret")).toBe(false);
      expect(call.body.has("resource")).toBe(false);
      expect(call.authorization).toBe("");
      expect(call.cookie).toBe("");
    }
    await h.grant(consumer.group, first.id, "selected");
    const count = h.upstream.calls.length;
    const blocked = await consumer.call(dm, { query: { channel: "D123" } });
    expect(blocked.error).toBeDefined();
    expect(h.upstream.calls).toHaveLength(count);
    const status = await h.request(`connections/${first.id}/oauth`);
    expect(JSON.stringify(status.body)).not.toContain("secret-canary");
  } finally {
    await consumer?.client.close();
    await h.close();
  }
});

test("Slack bot-only, missing-scope and denied grants cannot replace a working user connection", async ({
  installation,
}) => {
  const h = await slackWebApiHarness(installation);
  try {
    const connection = await h.create();
    await h.authorize(connection.id);
    const initial = await h.request(`connections/${connection.id}/oauth`);
    const scope = h.upstream.oauth.controls.scope;
    for (const shape of [
      "slack-bot",
      "slack-error",
      "slack-rfc-bot-marker",
      "slack-rfc-ambiguous",
      "missing-scope",
      "denied",
    ]) {
      h.upstream.oauth.controls.tokenShape = shape.startsWith("slack-")
        ? shape
        : "slack-rfc";
      h.upstream.oauth.controls.scope =
        shape === "missing-scope" ? "channels:read" : scope;
      h.upstream.oauth.controls.authorizationError =
        shape === "denied" ? "access_denied" : "";
      const attempt = await h.start(connection.id);
      const result = await h.complete(attempt);
      if (shape === "missing-scope") {
        expect(result.status).toBe(200);
        expect(result.body.requiredScopesMissing).toBe(true);
        const refused = await h.request(
          `connections/${connection.id}/oauth/confirm`,
          {
            attemptId: attempt.attemptId,
            revision: attempt.revision,
            confirmUnverifiedAccount: true,
          },
          "POST",
          attempt.headers,
        );
        expect(refused.status).not.toBe(200);
      } else {
        expect(result.status, JSON.stringify(result.body)).not.toBe(200);
      }
      expect(JSON.stringify(result.body)).not.toContain("secret-canary");
      const retained = await h.request(`connections/${connection.id}/oauth`);
      expect(retained.body.status).toBe("ready");
      expect(retained.body.grant).toEqual(initial.body.grant);
    }
    expect(h.upstream.calls).toHaveLength(0);
  } finally {
    await h.close();
  }
});

test("Slack reads preserve API error envelopes and never retry rate limits or lost responses", async ({
  installation,
  page,
}) => {
  const h = await slackWebApiHarness(installation);
  let consumer: Awaited<ReturnType<typeof h.consumer>> | undefined;
  try {
    const connection = await h.create();
    await h.authorize(connection.id);
    consumer = await h.consumer(page, [connection.id]);
    const search = await consumer.item(connection.id, "/search.messages");
    const result = await consumer.call(search, {
      query: { query: "in:community hello & world", count: 5, page: 1 },
    });
    expect(result.result.structuredContent.messages.matches[0].text).toBe(
      "work search result",
    );
    expect(
      new URL(
        h.upstream.calls[0]?.url ?? "",
        h.upstream.endpoint,
      ).searchParams.get("query"),
    ).toBe("in:community hello & world");
    h.upstream.controls.output = {
      ok: false,
      error: "missing_scope",
      needed: "search:read",
    };
    const error = await consumer.call(search, { query: { query: "hello" } });
    expect(error.result.structuredContent).toEqual(h.upstream.controls.output);
    for (const mode of ["rate-limit", "lost"]) {
      h.upstream.controls.status = mode === "rate-limit" ? 429 : 200;
      h.upstream.controls.lost = mode === "lost";
      const before = h.upstream.calls.length;
      const failed = await consumer.call(search, { query: { query: "hello" } });
      expect(
        failed.error ?? (failed.result?.isError ? failed.result : undefined),
      ).toBeDefined();
      expect(h.upstream.calls).toHaveLength(before + 1);
      expect(JSON.stringify(failed)).not.toContain(
        "slack-error-content-canary",
      );
    }
  } finally {
    await consumer?.client.close();
    await h.close();
  }
});

test("Slack setup stays in Connections and later workspaces go straight to authorization", async ({
  installation,
  page,
}, testInfo) => {
  const app = await consumerInstallation(installation);
  try {
    await page.context().addCookies(
      app.cookie.split("; ").map((pair) => {
        const at = pair.indexOf("=");
        return {
          name: pair.slice(0, at),
          value: pair.slice(at + 1),
          url: installation.url,
        };
      }),
    );
    await page.goto(`${installation.url}/connections/new`);
    await page.getByRole("link", { name: "Slack", exact: true }).click();
    await expect(page.getByRole("main")).toContainText(
      "Register a Patchbay Slack app",
    );
    await expect(page.locator('a[href^="patchbay-slack:"]')).toHaveCount(0);
    await page
      .getByLabel("Connection name", { exact: true })
      .fill("Slack Community");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page
      .getByRole("button", { name: "Add connection", exact: true })
      .click();
    await expect(
      page.getByLabel("Slack client ID", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByLabel("Slack client secret", { exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Authorize / reconnect", exact: true }),
    ).toBeDisabled();
    await page
      .getByText("Create the Slack app from a manifest", { exact: true })
      .click();
    const manifestText = await page
      .getByRole("region", { name: "Slack app manifest" })
      .textContent();
    const manifest = JSON.parse(manifestText ?? "");
    expect(manifest.oauth_config.pkce_enabled).toBe(true);
    expect(manifest.oauth_config.redirect_urls[0]).toContain(
      "/api/upstream/oauth/callback/",
    );
    expect(manifest.oauth_config.scopes.user).toContain("im:history");
    expect(manifest.oauth_config.scopes.bot).toBeUndefined();
    expect(manifest.features).toBeUndefined();
    expect(manifest.oauth_config.scopes.user).not.toContain("chat:write");
    await page.getByLabel("Slack client ID", { exact: true }).fill("123.456");
    await page
      .getByRole("button", { name: "Save app setup", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Authorize / reconnect", exact: true }),
    ).toBeEnabled();
    const firstAuthenticationUrl = page.url();
    await page.route(
      "https://slack.com/oauth/v2_user/authorize**",
      async (route) => {
        await route.fulfill({
          contentType: "text/html",
          body: "<h1>Slack authorization</h1>",
        });
      },
    );
    await page.goto(`${installation.url}/connections/new`);
    await page.getByRole("link", { name: "Slack", exact: true }).click();
    await expect(page.getByRole("main")).toContainText(
      "Slack app is configured for this installation.",
    );
    await page
      .getByLabel("Connection name", { exact: true })
      .fill("Slack second workspace");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page
      .getByRole("button", { name: "Continue to Slack", exact: true })
      .click();
    await expect(page).toHaveURL(
      /^https:\/\/slack\.com\/oauth\/v2_user\/authorize\?/,
    );
    expect(new URL(page.url()).searchParams.get("client_id")).toBe("123.456");

    await page.goto(`${installation.url}/connections`);
    await page
      .getByRole("region", { name: "Slack connections", exact: true })
      .getByRole("link", { name: "Manage app setup", exact: true })
      .click();
    await expect(page).toHaveURL(/\/connections\/slack-app$/);
    await expect(
      page.getByRole("heading", { name: "Slack app setup", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByLabel("Slack client ID", { exact: true }),
    ).toHaveValue("123.456");
    await page.getByLabel("Slack client ID", { exact: true }).fill("789.012");
    await page
      .getByRole("button", { name: "Save Slack app", exact: true })
      .click();
    await expect(page.getByRole("status")).toContainText(
      "Slack app saved for new workspace Connections.",
    );
    await page.screenshot({
      path: testInfo.outputPath("slack-app-setup-desktop.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(390);
    await page.screenshot({
      path: testInfo.outputPath("slack-app-setup-mobile.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 1280, height: 720 });
    await page
      .getByRole("link", { name: "Back to Connections", exact: true })
      .click();
    await expect(page).toHaveURL(`${installation.url}/connections`);

    await page.goto(firstAuthenticationUrl);
    await expect(
      page.getByRole("region", { name: "Installation Slack app" }),
    ).toContainText("This Connection keeps its existing app binding: 123.456.");
    await expect(
      page.getByLabel("Slack client ID", { exact: true }),
    ).toHaveCount(0);
    await page
      .getByRole("link", { name: "Manage Slack app", exact: true })
      .click();
    await expect(page).toHaveURL(/\/connections\/slack-app\?connection=/);
    await page
      .getByRole("link", { name: "Back to connection", exact: true })
      .click();
    await expect(page).toHaveURL(firstAuthenticationUrl);
    await page.goto(`${installation.url}/settings`);
    await expect(
      page.getByLabel("Slack client ID", { exact: true }),
    ).toHaveCount(0);
    await page.goto(`${installation.url}/connections/new`);
    await page.getByRole("link", { name: "Slack", exact: true }).click();
    await page
      .getByLabel("Connection name", { exact: true })
      .fill("Slack reviewed draft");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(
      page.getByRole("heading", {
        name: "Ready to connect Slack",
        exact: true,
      }),
    ).toBeVisible();
    const changed = await fetch(
      `${installation.url}/api/management/v1/upstream/oauth/apps/slack`,
      {
        method: "PUT",
        headers: app.headers,
        body: JSON.stringify({ clientId: "135.246", revision: 2 }),
      },
    );
    expect(changed.status).toBe(200);
    const refreshed = page.waitForResponse(async (response) => {
      if (
        response.request().method() !== "GET" ||
        !response.url().includes("/_serverFn/")
      ) {
        return false;
      }
      const body = await response.text();
      return body.includes("135.246");
    });
    await page.evaluate(() =>
      window.dispatchEvent(new Event("visibilitychange")),
    );
    await refreshed;
    await page
      .getByRole("button", { name: "Continue to Slack", exact: true })
      .click();
    await expect(page).toHaveURL(
      /\/connections\/[^/]+\/authentication\?startFailed=true$/,
    );
    const staleConnectionId = new URL(page.url()).pathname.split("/")[2];
    const rejected = await fetch(
      `${installation.url}/api/management/v1/connections/${staleConnectionId}/oauth`,
      { headers: app.headers },
    );
    const rejectedSetup = await rejected.json();
    expect(rejectedSetup.configured).toBe(false);
  } finally {
    await app.server.stop();
  }
});

test("a local Slack fork cannot inherit the installation app registration", async ({
  installation,
}) => {
  const h = await slackWebApiHarness(installation);
  try {
    const registered = await h.request(
      "upstream/oauth/apps/slack",
      { clientId: "installation-app", revision: 0 },
      "PUT",
    );
    expect(registered.status).toBe(200);
    const connection = await h.create("Local Slack app");
    const status = await h.request(`connections/${connection.id}/oauth`);
    expect(status.body.installationAppSupported).toBe(false);
    expect(status.body.appRegistration).toBeNull();
    const start = await h.request(`connections/${connection.id}/oauth/start`, {
      revision: connection.revision,
    });
    expect(start.status).toBe(503);
    expect(start.body.error.code).toBe("UPSTREAM_OAUTH_SETUP_REQUIRED");
  } finally {
    await h.close();
  }
});
