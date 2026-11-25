import {
  catalogOAuthPublicSetup,
  providerDefinitionSchema,
  upstreamOAuthSetupSchema,
} from "@patchbay/contracts";
import { controlledClient } from "./consumer-client.js";
import { consumerInstallation } from "./consumer-installation.js";
import { expect, test } from "./installation.js";
import { updateRpc } from "./provider-updates.js";
import { connectUpstream, upstreamOAuthFixture } from "./upstream-oauth.js";

test("Slack is offered as a user OAuth app with an explicit source-access explanation", async ({
  installation,
  page,
}, testInfo) => {
  const app = await consumerInstallation(installation);
  try {
    const response = await fetch(
      `${installation.url}/api/management/v1/catalog`,
      { headers: app.headers },
    );
    const catalog = await response.json();
    const provider = catalog.providers.find(
      (entry: { providerId: string }) => entry.providerId === "slack",
    );
    expect(provider?.status).toBe("compatible");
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
    await page.getByText("Other Slack setup methods", { exact: true }).click();
    await page
      .getByRole("link", { name: "Use Slack hosted MCP", exact: true })
      .click();
    await expect(page.getByRole("main")).toContainText(
      "authorizing Slack user",
    );
    await expect(page.getByRole("main")).toContainText("channel allowlist");
    const forkResponse = await fetch(
      `${installation.url}/api/management/v1/catalog/local/fork`,
      {
        method: "POST",
        headers: app.headers,
        body: JSON.stringify({
          origin: "bundled",
          providerId: "slack",
          revision: provider.revision,
          digest: provider.digest,
        }),
      },
    );
    const fork = await forkResponse.json();
    const definition = providerDefinitionSchema.parse(
      JSON.parse(fork.definitionJson),
    );
    const releasedSetup = definition.setups.find(
      (setup) => setup.id === "hosted-mcp",
    );
    if (!releasedSetup) {
      throw new Error("Missing Slack recipe");
    }
    const oauth = catalogOAuthPublicSetup(releasedSetup);
    expect(oauth).toMatchObject({
      issuer: "https://mcp.slack.com",
      resource: "https://mcp.slack.com",
      tokenResponseProfile: "slack-user",
      registration: "preregistered",
      clientAuthMethod: "client_secret_post",
    });
    await page
      .getByLabel("Connection name", { exact: true })
      .fill("Slack Work");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page
      .getByRole("button", { name: "Add connection", exact: true })
      .click();
    await expect(
      page.getByLabel("Slack client ID", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByLabel("Slack client secret", { exact: true }),
    ).toHaveAttribute("type", "password");
    await expect(
      page.getByRole("button", { name: "Authorize / reconnect", exact: true }),
    ).toBeDisabled();
    await expect(page.locator("p.break-all").first()).toContainText(
      "/api/upstream/oauth/callback/",
    );
    await page.screenshot({
      path: testInfo.outputPath("slack-setup-desktop.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: testInfo.outputPath("slack-setup-mobile.png"),
      fullPage: true,
    });
  } finally {
    await app.server.stop();
  }
});

test("Slack's catalog recipe accepts app credentials and completes explicit browser consent", async ({
  installation,
  page,
}) => {
  test.setTimeout(60_000);
  const app = await consumerInstallation(installation);
  const upstream = await upstreamOAuthFixture(true);
  await app.server.stop();
  const server = installation.serve([
    "--origin",
    installation.url,
    "--dev-consumer-oauth",
    "--dev-upstream-oauth",
    "--dev-catalog",
  ]);
  await server.ready();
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
  try {
    const catalog = await request("catalog");
    const released = catalog.providers.find(
      (entry: { providerId: string }) => entry.providerId === "slack",
    );
    const fork = await request("catalog/local/fork", {
      origin: "bundled",
      providerId: "slack",
      revision: released.revision,
      digest: released.digest,
    });
    const definition = providerDefinitionSchema.parse(
      JSON.parse(fork.definitionJson),
    );
    const recipe = definition.setups.find((setup) => setup.id === "hosted-mcp");
    if (
      !recipe ||
      !("url" in recipe.target) ||
      recipe.authentication.type !== "oauth-code"
    ) {
      throw new Error("Missing Slack hosted MCP recipe");
    }
    recipe.target.url = upstream.resource.endpoint;
    const oauth = recipe.authentication.setup;
    oauth.issuer = upstream.origin;
    oauth.resource = upstream.origin;
    oauth.metadataEndpoint = `${upstream.origin}/metadata`;
    oauth.resourceMetadataEndpoint = `${upstream.origin}/resource-metadata`;
    oauth.authorizationEndpoint = `${upstream.origin}/authorize`;
    oauth.tokenEndpoint = `${upstream.origin}/token`;
    upstream.controls.iss = false;
    upstream.controls.resource = upstream.origin;
    upstream.controls.tokenShape = "slack";
    upstream.controls.scope = oauth.scopes.join(",");
    const local = await request(
      `catalog/local/import?providerId=${fork.providerId}&revision=1`,
      definition,
    );
    const input = {
      origin: "local",
      providerId: local.providerId,
      revision: local.revision,
      digest: local.digest,
      setupId: "hosted-mcp",
      name: "Slack controlled",
      account: "Controlled Slack user",
      resource: "Slack user access",
      network: "internal",
      allowPlaintextCredentials: true,
      acknowledgeStale: false,
    };
    const preview = await request("catalog/create/preview", input);
    const connection = await request("catalog/create", {
      ...input,
      confirmation: preview.confirmation,
    });
    const setup = upstreamOAuthSetupSchema.parse(
      catalogOAuthPublicSetup(recipe),
    );
    for (const endpoint of [
      setup.metadataEndpoint,
      setup.resourceMetadataEndpoint,
      setup.authorizationEndpoint,
      setup.tokenEndpoint,
    ]) {
      if (endpoint) {
        endpoint.network = "internal";
        endpoint.allowLoopbackHttp = true;
      }
    }
    setup.clientId = "shared-client";
    setup.clientSecret = "app-secret-canary";
    const changedProfile = { ...setup, tokenResponseProfile: undefined };
    const rejected = await fetch(
      `${installation.url}/api/management/v1/connections/${connection.id}/oauth/setup`,
      {
        method: "POST",
        headers: app.headers,
        body: JSON.stringify({
          revision: connection.revision,
          setup: changedProfile,
        }),
      },
    );
    expect(rejected.status).not.toBe(200);
    expect(upstream.traffic).toHaveLength(0);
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
    await page.goto(
      `${installation.url}/connections/${connection.id}/authentication`,
    );
    await page.getByText("Advanced OAuth setup", { exact: true }).click();
    await page
      .getByLabel("OAuth app setup JSON", { exact: true })
      .fill(JSON.stringify(setup));
    await page
      .getByRole("button", { name: "Save advanced app setup", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Authorize / reconnect", exact: true }),
    ).toBeEnabled();
    await page
      .getByLabel("Slack client ID", { exact: true })
      .fill("shared-client");
    await page
      .getByLabel("Slack client secret", { exact: true })
      .fill("app-secret-canary");
    await page
      .getByRole("button", { name: "Save app setup", exact: true })
      .click();
    await expect(
      page.getByLabel("Slack client secret", { exact: true }),
    ).toHaveValue("");
    await page
      .getByRole("button", { name: "Authorize / reconnect", exact: true })
      .click();
    await expect(
      page.getByRole("heading", {
        name: "Confirm upstream account",
        exact: true,
      }),
    ).toBeVisible();
    expect(
      (await request(`connections/${connection.id}`)).credential.configured,
    ).toBe(false);
    await expect(page.getByRole("main")).not.toContainText("secret-canary");
    await page
      .getByRole("button", {
        name: "Confirm and use this account",
        exact: true,
      })
      .click();
    await expect(
      page.getByRole("button", { name: "Refresh tools", exact: true }),
    ).toBeVisible();
    const current = await request(`connections/${connection.id}`);
    expect(current.credential.configured).toBe(true);
    const guidance = await request(
      `connections/${connection.id}/oauth/guidance`,
    );
    expect(JSON.stringify(guidance)).not.toContain("secret-canary");
    expect(
      upstream.traffic.filter((call) => call.path === "/register"),
    ).toHaveLength(0);
    expect(
      upstream.traffic.filter((call) => call.path === "/token"),
    ).toHaveLength(1);
    expect(
      upstream.resource.calls.filter((call) => call.method === "tools/call"),
    ).toHaveLength(0);
  } finally {
    await server.stop();
    await upstream.close();
  }
});

test("MCP OAuth binds an explicitly configured resource origin to its endpoint", async ({
  installation,
}) => {
  const upstream = await upstreamOAuthFixture(true);
  const app = await consumerInstallation(installation);
  await app.server.stop();
  const server = installation.serve([
    "--origin",
    installation.url,
    "--dev-consumer-oauth",
    "--dev-upstream-oauth",
  ]);
  await server.ready();
  try {
    upstream.controls.resource = upstream.origin;
    const connection = await connectUpstream(
      installation,
      app.headers,
      upstream,
      "private",
      {},
      {
        ...upstream.setup(),
        resource: upstream.origin,
      },
    );
    const tokenCalls = upstream.traffic.filter(
      (call) => call.path === "/token",
    );
    expect(tokenCalls).toHaveLength(1);
    expect(tokenCalls[0]?.body.get("resource")).toBe(upstream.origin);
    const response = await fetch(
      `${installation.url}/api/management/v1/connections/${connection.id}/oauth`,
      { headers: app.headers },
    );
    expect(response.status).toBe(200);
    const status = await response.json();
    expect(status.grant.resource).toBe(upstream.origin);
  } finally {
    await server.stop();
    await upstream.close();
  }
});

test("Slack user grants normalize nested scope evidence and rotate after restart", async ({
  installation,
  page,
}) => {
  test.setTimeout(60_000);
  const upstream = await upstreamOAuthFixture(true);
  const app = await consumerInstallation(installation);
  await app.server.stop();
  const args = [
    "--origin",
    installation.url,
    "--dev-consumer-oauth",
    "--dev-upstream-oauth",
  ];
  let server = installation.serve(args);
  await server.ready();
  const client = await controlledClient(installation.url);
  try {
    upstream.controls.resource = upstream.origin;
    upstream.controls.tokenShape = "slack";
    upstream.controls.scope = "read,write";
    upstream.controls.expiresIn = 120;
    const connection = await connectUpstream(
      installation,
      app.headers,
      upstream,
      "private",
      {},
      {
        ...upstream.setup(),
        resource: upstream.origin,
        scopes: ["read", "write"],
        tokenResponseProfile: "slack-user",
      },
    );
    const base = `${installation.url}/api/management/v1/connections/${connection.id}`;
    const status = await fetch(`${base}/oauth`, { headers: app.headers });
    const body = await status.json();
    expect(body.grant.reportedScopes).toEqual(["read", "write"]);
    expect(body.grant.refreshTokenAvailable).toBe(true);
    expect(JSON.stringify(body)).not.toContain("secret-canary");
    upstream.controls.expiresIn = 3600;
    const work = await connectUpstream(
      installation,
      app.headers,
      upstream,
      "work",
      {},
      {
        ...upstream.setup("work"),
        resource: upstream.origin,
        scopes: ["read", "write"],
        tokenResponseProfile: "slack-user",
      },
    );
    await server.stop();
    await installation.advanceClock(70_000);
    upstream.controls.tokenShape = "slack-nested";
    upstream.controls.expiresIn = 3600;
    server = installation.serve(args);
    await server.ready();
    const probe = await fetch(`${base}/probe`, {
      method: "POST",
      headers: app.headers,
      body: "{}",
    });
    expect(probe.status).toBe(200);
    const refreshes = upstream.traffic.filter(
      (call) =>
        call.path === "/token" &&
        call.body.get("grant_type") === "refresh_token",
    );
    expect(refreshes).toHaveLength(1);
    expect(refreshes[0]?.body.get("resource")).toBe(upstream.origin);
    expect(
      upstream.resource.calls.some(
        (call) =>
          call.authorization === "Bearer access-private-rotated-secret-canary",
      ),
    ).toBe(true);
    const workProbe = await fetch(
      `${installation.url}/api/management/v1/connections/${work.id}/probe`,
      { method: "POST", headers: app.headers, body: "{}" },
    );
    expect(workProbe.status).toBe(200);
    expect(upstream.resource.calls.at(-1)?.authorization).toBe(
      "Bearer access-work-secret-canary",
    );
    const group = await app.group("Slack readers");
    const granted = await fetch(
      `${installation.url}/api/management/v1/access-groups/${group.id}/grants/${connection.id}`,
      {
        method: "PUT",
        headers: app.headers,
        body: JSON.stringify({ revision: group.revision, mode: "all" }),
      },
    );
    expect(granted.status).toBe(200);
    const tokens = await client.enroll(page, group.resource, group.password);
    const inspected = await fetch(base, { headers: app.headers });
    const inspection = await inspected.json();
    const tool = inspection.tools[0];
    expect(tool).toBeDefined();
    const callArguments = {
      connectionId: connection.id,
      toolId: tool.id,
      definitionFingerprint: tool.fingerprint,
      arguments: { query: "slack-check" },
    };
    const called = await updateRpc(
      group.resource,
      tokens.access_token,
      "patchbay.call",
      callArguments,
    );
    expect(called.result?.isError).not.toBe(true);
    expect(upstream.resource.calls.at(-1)).toMatchObject({
      method: "tools/call",
      authorization: "Bearer access-private-rotated-secret-canary",
      cookie: undefined,
    });
    const currentGroup = await fetch(
      `${installation.url}/api/management/v1/access-groups/${group.id}`,
      { headers: app.headers },
    );
    const groupBody = await currentGroup.json();
    const blocked = await fetch(
      `${installation.url}/api/management/v1/access-groups/${group.id}/grants/${connection.id}`,
      {
        method: "PUT",
        headers: app.headers,
        body: JSON.stringify({
          revision: groupBody.revision,
          mode: "selected",
        }),
      },
    );
    expect(blocked.status).toBe(200);
    const before = upstream.resource.calls.filter(
      (call) => call.method === "tools/call",
    ).length;
    const denied = await updateRpc(
      group.resource,
      tokens.access_token,
      "patchbay.call",
      callArguments,
    );
    expect(denied.error ?? denied.result?.isError).toBeTruthy();
    expect(
      upstream.resource.calls.filter((call) => call.method === "tools/call"),
    ).toHaveLength(before);
    expect(upstream.traffic.every((call) => !call.cookie)).toBe(true);
  } finally {
    await client.close();
    await server.stop();
    await upstream.close();
  }
});

test("MCP OAuth rejects foreign or mismatched resource declarations before consent", async ({
  installation,
}) => {
  const upstream = await upstreamOAuthFixture(true);
  const app = await consumerInstallation(installation);
  await app.server.stop();
  const server = installation.serve([
    "--origin",
    installation.url,
    "--dev-consumer-oauth",
    "--dev-upstream-oauth",
  ]);
  await server.ready();
  try {
    const response = await fetch(
      `${installation.url}/api/management/v1/connections`,
      {
        method: "POST",
        headers: app.headers,
        body: JSON.stringify({
          name: "Slack",
          providerName: "Slack fixture",
          endpoint: upstream.resource.endpoint,
          network: "internal",
          allowPlaintextCredentials: true,
          protocolVersion: "2026-07-28",
          credential: { type: "oauth" },
        }),
      },
    );
    const connection = await response.json();
    for (const resource of [
      "https://foreign.example",
      `${upstream.origin}/mc`,
      `${upstream.origin}/?audience=other`,
      upstream.origin,
    ]) {
      upstream.controls.resource = upstream.resource.endpoint;
      const configured = await fetch(
        `${installation.url}/api/management/v1/connections/${connection.id}/oauth/setup`,
        {
          method: "POST",
          headers: app.headers,
          body: JSON.stringify({
            revision: connection.revision,
            setup: { ...upstream.setup(), resource },
          }),
        },
      );
      expect(configured.status).not.toBe(200);
    }
    expect(
      upstream.traffic.filter((call) =>
        ["/authorize", "/token", "/register"].includes(call.path),
      ),
    ).toHaveLength(0);
  } finally {
    await server.stop();
    await upstream.close();
  }
});

test("Slack rejects bot and failed grants without replacing the applied user credentials", async ({
  installation,
}) => {
  test.setTimeout(60_000);
  const upstream = await upstreamOAuthFixture(true);
  const app = await consumerInstallation(installation);
  await app.server.stop();
  const server = installation.serve([
    "--origin",
    installation.url,
    "--dev-consumer-oauth",
    "--dev-upstream-oauth",
  ]);
  await server.ready();
  try {
    upstream.controls.tokenShape = "slack-nested";
    const connection = await connectUpstream(
      installation,
      app.headers,
      upstream,
      "private",
      {},
      { ...upstream.setup(), tokenResponseProfile: "slack-user" },
    );
    const base = `${installation.url}/api/management/v1/connections/${connection.id}`;
    for (const shape of [
      "slack-bot",
      "slack-error",
      "standard",
      "slack",
      "slack-rfc",
      "slack-rfc-bot-marker",
      "slack-rfc-ambiguous",
    ]) {
      upstream.controls.tokenShape = shape;
      upstream.controls.scope = shape === "slack" ? "read,,write" : "read";
      const start = await fetch(`${base}/oauth/start`, {
        method: "POST",
        headers: app.headers,
        body: JSON.stringify({ revision: connection.revision }),
      });
      expect(start.status).toBe(200);
      const attempt = await start.json();
      const flow = start.headers
        .getSetCookie()
        .map((cookie) => cookie.split(";")[0])
        .join("; ");
      const callback = await upstream.callback(attempt.authorizationUrl);
      const completed = await fetch(
        `${callback.origin}${callback.pathname}/complete`,
        {
          method: "POST",
          headers: { ...app.headers, Cookie: `${app.cookie}; ${flow}` },
          body: JSON.stringify({ query: callback.search }),
        },
      );
      expect(completed.status).not.toBe(200);
      expect(await completed.text()).not.toContain("secret-canary");
      const probe = await fetch(`${base}/probe`, {
        method: "POST",
        headers: app.headers,
        body: "{}",
      });
      expect(probe.status).toBe(200);
      expect(upstream.resource.calls.at(-1)?.authorization).toBe(
        "Bearer access-private-secret-canary",
      );
    }
    expect(
      upstream.resource.calls.filter((call) => call.method === "tools/call"),
    ).toHaveLength(0);
    const output = server.output();
    expect(output.stdout + output.stderr).not.toContain("secret-canary");
  } finally {
    await server.stop();
    await upstream.close();
  }
});
