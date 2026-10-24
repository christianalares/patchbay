import { consumerInstallation } from "./consumer-installation.js";
import { expect, test } from "./installation.js";
import { browserHeaders } from "./management.js";
import { upstreamOAuthFixture } from "./upstream-oauth.js";

test("Owner stages an independent upstream grant through inert callback and explicitly applies it", async ({
  installation,
}) => {
  const upstream = await upstreamOAuthFixture();
  try {
    const runtime = await consumerInstallation(installation);
    await runtime.server.stop();
    const oauthServer = installation.serve([
      "--origin",
      installation.url,
      "--dev-consumer-oauth",
      "--dev-upstream-oauth",
    ]);
    await oauthServer.ready();
    const base = `${installation.url}/api/management/v1/connections`;
    const created = await fetch(base, {
      method: "POST",
      headers: runtime.headers,
      body: JSON.stringify({
        name: "Private",
        providerName: "Controlled OAuth",
        endpoint: upstream.resource.endpoint,
        network: "internal",
        allowPlaintextCredentials: true,
        protocolVersion: "2026-07-28",
        credential: { type: "oauth" },
      }),
    });
    expect(created.status).toBe(200);
    const connection = await created.json();
    const configured = await fetch(`${base}/${connection.id}/oauth/setup`, {
      method: "POST",
      headers: runtime.headers,
      body: JSON.stringify({
        revision: connection.revision,
        setup: upstream.setup(),
      }),
    });
    expect(configured.status).toBe(200);
    const setup = await configured.json();
    expect(setup.callback).toMatch(/\/api\/upstream\/oauth\/callback\//);
    expect(JSON.stringify(setup)).not.toContain("secret-canary");
    const started = await fetch(`${base}/${connection.id}/oauth/start`, {
      method: "POST",
      headers: runtime.headers,
      body: JSON.stringify({ revision: setup.revision }),
    });
    expect(started.status).toBe(200);
    const attempt = await started.json();
    const flowCookie = started.headers
      .getSetCookie()
      .map((value) => {
        return value.split(";")[0];
      })
      .join("; ");
    const callback = await upstream.callback(attempt.authorizationUrl);
    const landing = await fetch(callback);
    expect(landing.status).toBe(200);
    expect(landing.headers.get("referrer-policy")).toBe("no-referrer");
    expect(
      upstream.traffic.filter((call) => {
        return call.path === "/token";
      }),
    ).toHaveLength(0);
    const staged = await fetch(
      `${callback.origin}${callback.pathname}/complete`,
      {
        method: "POST",
        headers: browserHeaders(
          installation.url,
          `${runtime.cookie}; ${flowCookie}`,
        ),
        body: JSON.stringify({ query: callback.search }),
      },
    );
    expect(staged.status).toBe(200);
    const preview = await staged.json();
    expect(preview).toMatchObject({
      accountVerified: false,
      scopes: ["read"],
      connectionId: connection.id,
    });
    const before = await fetch(`${base}/${connection.id}`, {
      headers: runtime.headers,
    });
    const beforeBody = await before.json();
    expect(beforeBody.credential.configured).toBe(false);
    const applied = await fetch(`${base}/${connection.id}/oauth/confirm`, {
      method: "POST",
      headers: browserHeaders(
        installation.url,
        `${runtime.cookie}; ${flowCookie}`,
      ),
      body: JSON.stringify({
        attemptId: preview.attemptId,
        revision: setup.revision,
        confirmUnverifiedAccount: true,
      }),
    });
    expect(applied.status).toBe(200);
    const probe = await fetch(`${base}/${connection.id}/probe`, {
      method: "POST",
      headers: runtime.headers,
      body: "{}",
    });
    expect(probe.status).toBe(200);
    expect(
      upstream.resource.calls
        .filter((call) => {
          return call.method === "tools/list";
        })
        .map((call) => {
          return call.authorization;
        }),
    ).toEqual(["Bearer access-private-secret-canary"]);
    expect(
      upstream.traffic.filter((call) => {
        return call.path === "/token";
      }),
    ).toHaveLength(1);
    expect(
      upstream.traffic.every((call) => {
        return !call.cookie;
      }),
    ).toBe(true);
    await oauthServer.stop();
    const logs = oauthServer.output();
    expect(logs.stdout + logs.stderr + JSON.stringify(preview)).not.toContain(
      "secret-canary",
    );
  } finally {
    await upstream.close();
  }
});

async function connectUpstream(
  installation: Parameters<typeof consumerInstallation>[0],
  headers: Record<string, string>,
  upstream: Awaited<ReturnType<typeof upstreamOAuthFixture>>,
  account: string,
  settings: Record<string, unknown> = {},
  oauthSetup: unknown = upstream.setup(account),
) {
  const base = `${installation.url}/api/management/v1/connections`;
  const created = await fetch(base, {
    method: "POST",
    headers,
    body: JSON.stringify({
      name: account,
      providerName: "Controlled OAuth",
      endpoint: upstream.resource.endpoint,
      network: "internal",
      allowPlaintextCredentials: true,
      protocolVersion: "2026-07-28",
      credential: { type: "oauth" },
      ...settings,
    }),
  });
  expect(created.status).toBe(200);
  const connection = await created.json();
  const configured = await fetch(`${base}/${connection.id}/oauth/setup`, {
    method: "POST",
    headers,
    body: JSON.stringify({ revision: connection.revision, setup: oauthSetup }),
  });
  expect(configured.status).toBe(200);
  const setup = await configured.json();
  const started = await fetch(`${base}/${connection.id}/oauth/start`, {
    method: "POST",
    headers,
    body: JSON.stringify({ revision: setup.revision }),
  });
  expect(started.status).toBe(200);
  const attempt = await started.json();
  const flowCookie = started.headers
    .getSetCookie()
    .map((value) => {
      return value.split(";")[0];
    })
    .join("; ");
  const callback = await upstream.callback(attempt.authorizationUrl);
  const boundHeaders = {
    ...headers,
    Cookie: `${headers.Cookie}; ${flowCookie}`,
  };
  const staged = await fetch(
    `${callback.origin}${callback.pathname}/complete`,
    {
      method: "POST",
      headers: boundHeaders,
      body: JSON.stringify({ query: callback.search }),
    },
  );
  expect(staged.status).toBe(200);
  const preview = await staged.json();
  const applied = await fetch(`${base}/${connection.id}/oauth/confirm`, {
    method: "POST",
    headers: boundHeaders,
    body: JSON.stringify({
      attemptId: preview.attemptId,
      revision: setup.revision,
      confirmUnverifiedAccount: true,
    }),
  });
  expect(applied.status).toBe(200);
  const appliedBody = await applied.json();
  return { ...connection, revision: appliedBody.revision };
}

test("two same-app grants survive restart and concurrent expiry uses one durable rotation", async ({
  installation,
}) => {
  const upstream = await upstreamOAuthFixture();
  try {
    upstream.controls.expiresIn = 120;
    const runtime = await consumerInstallation(installation);
    await runtime.server.stop();
    const serve = () => {
      return installation.serve([
        "--origin",
        installation.url,
        "--dev-consumer-oauth",
        "--dev-upstream-oauth",
      ]);
    };
    let server = serve();
    await server.ready();
    const privateAccount = await connectUpstream(
      installation,
      runtime.headers,
      upstream,
      "private",
    );
    const workAccount = await connectUpstream(
      installation,
      runtime.headers,
      upstream,
      "work",
    );
    const probe = (id: string) => {
      return fetch(
        `${installation.url}/api/management/v1/connections/${id}/probe`,
        {
          method: "POST",
          headers: runtime.headers,
          body: "{}",
        },
      );
    };
    const probeResponse1 = await probe(privateAccount.id);
    expect(probeResponse1.status).toBe(200);
    const probeResponse2 = await probe(workAccount.id);
    expect(probeResponse2.status).toBe(200);
    await server.stop();
    await installation.advanceClock(65_000);
    server = serve();
    await server.ready();
    upstream.controls.expiresIn = 3600;
    const results = await Promise.all([
      probe(privateAccount.id),
      probe(privateAccount.id),
    ]);
    expect(
      results.map((response) => {
        return response.status;
      }),
    ).toEqual([200, 200]);
    expect(
      upstream.traffic.filter((call) => {
        return (
          call.path === "/token" &&
          call.body.get("grant_type") === "refresh_token"
        );
      }),
    ).toHaveLength(1);
    const probeResponse3 = await probe(workAccount.id);
    expect(probeResponse3.status).toBe(200);
    expect(
      upstream.traffic.filter((call) => {
        return (
          call.path === "/token" &&
          call.body.get("grant_type") === "refresh_token"
        );
      }),
    ).toHaveLength(2);
    await server.stop();
    server = serve();
    await server.ready();
    const probeResponse4 = await probe(privateAccount.id);
    expect(probeResponse4.status).toBe(200);
    const probeResponse5 = await probe(workAccount.id);
    expect(probeResponse5.status).toBe(200);
    expect(
      upstream.traffic.filter((call) => {
        return call.path === "/token";
      }),
    ).toHaveLength(4);
    expect(
      upstream.resource.calls
        .filter((call) => {
          return call.method === "tools/list";
        })
        .map((call) => {
          return call.authorization;
        }),
    ).toEqual([
      "Bearer access-private-secret-canary",
      "Bearer access-work-secret-canary",
      "Bearer access-private-rotated-secret-canary",
      "Bearer access-private-rotated-secret-canary",
      "Bearer access-work-rotated-secret-canary",
      "Bearer access-private-rotated-secret-canary",
      "Bearer access-work-rotated-secret-canary",
    ]);
    await server.stop();
  } finally {
    await upstream.close();
  }
});

test("OpenAPI OAuth uses the shared grant without inventing an MCP resource indicator", async ({
  installation,
  page,
}) => {
  const { openapiFixture, description } = await import("./openapi.js");
  const { controlledClient } = await import("./consumer-client.js");
  const upstream = await upstreamOAuthFixture();
  const api = await openapiFixture();
  const runtime = await consumerInstallation(installation);
  await runtime.server.stop();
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
      runtime.headers,
      upstream,
      "work",
      {
        adapter: "openapi",
        endpoint: api.endpoint,
        securityScheme: "providerOAuth",
      },
    );
    const document = {
      ...description(api.endpoint),
      security: [{ providerOAuth: ["read"] }],
      components: {
        securitySchemes: {
          providerOAuth: {
            type: "oauth2",
            flows: {
              authorizationCode: {
                authorizationUrl: `${upstream.origin}/authorize`,
                tokenUrl: `${upstream.origin}/token`,
                scopes: { read: "Read items" },
              },
            },
          },
        },
      },
    };
    const uploaded = await fetch(
      `${installation.url}/api/management/v1/connections/${work.id}/openapi?revision=${work.revision}`,
      {
        method: "PUT",
        headers: runtime.headers,
        body: JSON.stringify(document),
      },
    );
    expect(uploaded.status).toBe(200);
    const inspected = await fetch(
      `${installation.url}/api/management/v1/connections/${work.id}`,
      { headers: runtime.headers },
    );
    const inspection = await inspected.json();
    expect(inspection.tools[0].available).toBe(true);
    const group = await runtime.group("OAuth API users");
    const granted = await fetch(
      `${installation.url}/api/management/v1/access-groups/${group.id}/grants/${work.id}`,
      {
        method: "PUT",
        headers: runtime.headers,
        body: JSON.stringify({ revision: group.revision, mode: "all" }),
      },
    );
    expect(granted.status).toBe(200);
    const tokens = await client.enroll(page, group.resource, group.password);
    const result = await upstreamRpc(
      group.resource,
      tokens.access_token,
      "patchbay.call",
      {
        connectionId: work.id,
        toolId: inspection.tools[0].id,
        definitionFingerprint: inspection.tools[0].fingerprint,
        arguments: { path: { id: "answer" } },
      },
    );
    expect(result.result, JSON.stringify(result)).toBeDefined();
    expect(api.requests).toHaveLength(1);
    expect(api.requests[0]?.headers.authorization).toBe(
      "Bearer access-work-secret-canary",
    );
    expect(api.requests[0]?.headers.cookie).toBeUndefined();
    expect(
      upstream.traffic
        .filter((call) => {
          return call.path === "/token";
        })
        .every((call) => {
          return !call.body.has("resource");
        }),
    ).toBe(true);
  } finally {
    await client.close();
    await upstream.close();
    await api.close();
    await server.stop();
  }
});

async function upstreamRpc(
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
  const payload = response.headers
    .get("content-type")
    ?.includes("text/event-stream")
    ? text
        .split("\n")
        .filter((line) => {
          return line.startsWith("data:");
        })
        .map((line) => {
          return line.slice(5);
        })
        .join("\n")
    : text;
  return JSON.parse(payload);
}

test("Owner browser reconnect shows unverified account and confirms only the staged grant", async ({
  installation,
  page,
}, testInfo) => {
  const { identifier, password } = await import("./management.js");
  const upstream = await upstreamOAuthFixture();
  const runtime = await consumerInstallation(installation);
  await runtime.server.stop();
  const server = installation.serve([
    "--origin",
    installation.url,
    "--dev-consumer-oauth",
    "--dev-upstream-oauth",
  ]);
  await server.ready();
  try {
    const connection = await connectUpstream(
      installation,
      runtime.headers,
      upstream,
      "private",
    );
    await page.goto(`${installation.url}/login`);
    await page.getByLabel("Owner identifier").fill(identifier);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("button", { name: "Inspect private" }).click();
    await page.getByRole("button", { name: "Manage upstream OAuth" }).click();
    await expect(
      page.getByRole("heading", { name: "Upstream OAuth — private" }),
    ).toBeVisible();
    const setupInput = page.getByLabel("OAuth app setup JSON");
    const failedSetup = JSON.stringify(upstream.setup("private"), null, 2);
    upstream.controls.metadataMode = "issuer";
    await setupInput.fill(failedSetup);
    await page.getByRole("button", { name: "Save app setup" }).click();
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(setupInput).toHaveValue(failedSetup);
    upstream.controls.metadataMode = "normal";
    await page.getByRole("button", { name: "Authorize / reconnect" }).click();
    await expect(
      page.getByRole("heading", { name: "Confirm upstream account" }),
    ).toBeVisible();
    await expect(
      page.getByText("Unverified account", { exact: true }),
    ).toBeVisible();
    expect(page.url()).not.toContain("code=");
    expect(page.url()).not.toContain("state=");
    await page.screenshot({
      path: testInfo.outputPath("upstream-oauth-desktop.png"),
      fullPage: true,
      animations: "disabled",
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: testInfo.outputPath("upstream-oauth-mobile.png"),
      fullPage: true,
      animations: "disabled",
    });
    await page
      .getByRole("button", { name: "Confirm and use this account" })
      .click();
    await expect(
      page.getByRole("heading", { name: "private", exact: true }),
    ).toBeVisible();
    const response = await fetch(
      `${installation.url}/api/management/v1/connections/${connection.id}`,
      { headers: runtime.headers },
    );
    const saved = await response.json();
    expect(saved.revision).toBe(connection.revision + 1);
    expect(
      upstream.traffic.filter((call) => {
        return call.path === "/token";
      }),
    ).toHaveLength(2);
  } finally {
    await upstream.close();
    await server.stop();
  }
});

test("management CLI configures safe OAuth setup and hands authorization to the Owner browser", async ({
  installation,
}) => {
  const { issue } = await import("./management.js");
  const upstream = await upstreamOAuthFixture();
  const runtime = await consumerInstallation(installation);
  await runtime.server.stop();
  const server = installation.serve([
    "--origin",
    installation.url,
    "--dev-consumer-oauth",
    "--dev-upstream-oauth",
  ]);
  await server.ready();
  try {
    const credential = await issue(installation.url, runtime.cookie);
    const created = await fetch(
      `${installation.url}/api/management/v1/connections`,
      {
        method: "POST",
        headers: runtime.headers,
        body: JSON.stringify({
          name: "CLI account",
          providerName: "Controlled OAuth",
          endpoint: upstream.resource.endpoint,
          network: "internal",
          allowPlaintextCredentials: true,
          protocolVersion: "2026-07-28",
          credential: { type: "oauth" },
        }),
      },
    );
    const connection = await created.json();
    const command = (operation: string, input?: unknown) => {
      return installation
        .launch(
          [
            "connection",
            operation,
            "--url",
            installation.url,
            "--id",
            connection.id,
            "--json",
            ...(input === undefined ? [] : ["--input-stdin"]),
          ],
          false,
          input === undefined ? undefined : JSON.stringify(input),
          { PATCHBAY_MANAGEMENT_TOKEN: credential.token },
        )
        .result();
    };
    const configured = await command("oauth-setup", {
      revision: connection.revision,
      setup: upstream.setup(),
    });
    expect(configured.code, configured.stderr).toBe(0);
    const status = await command("oauth-status");
    expect(status.code).toBe(0);
    expect(JSON.parse(status.stdout)).toMatchObject({
      clientId: "shared-client",
      requiredScopes: ["read"],
    });
    const authorize = await command("oauth-authorize");
    expect(authorize.code).toBe(0);
    expect(JSON.parse(authorize.stdout)).toMatchObject({
      url: `${installation.url}/connections?connection=${connection.id}`,
      browserOwnerSessionRequired: true,
    });
    expect(
      upstream.traffic.filter((call) => {
        return call.path === "/token" || call.path === "/authorize";
      }),
    ).toHaveLength(0);
    expect(configured.stdout + status.stdout + authorize.stdout).not.toContain(
      "secret-canary",
    );
    const bearerStart = await fetch(
      `${installation.url}/api/management/v1/connections/${connection.id}/oauth/start`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${credential.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ revision: 2 }),
      },
    );
    expect(bearerStart.status).toBe(403);
  } finally {
    await upstream.close();
    await server.stop();
  }
});

async function beginAttempt(
  installation: Parameters<typeof consumerInstallation>[0],
  headers: Record<string, string>,
  upstream: Awaited<ReturnType<typeof upstreamOAuthFixture>>,
  connection: { id: string; revision: number },
) {
  const response = await fetch(
    `${installation.url}/api/management/v1/connections/${connection.id}/oauth/start`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({ revision: connection.revision }),
    },
  );
  expect(response.status).toBe(200);
  const receipt = await response.json();
  const cookie = response.headers
    .getSetCookie()
    .map((entry) => {
      return entry.split(";")[0];
    })
    .join("; ");
  const callback = await upstream.callback(receipt.authorizationUrl);
  const bound = { ...headers, Cookie: `${headers.Cookie}; ${cookie}` };
  return {
    ...receipt,
    callback,
    headers: bound,
    cookie,
    complete(query = callback.search, requestHeaders = bound) {
      return fetch(`${callback.origin}${callback.pathname}/complete`, {
        method: "POST",
        headers: requestHeaders,
        body: JSON.stringify({ query }),
      });
    },
  };
}

test("callback rejects swapped proofs, issuer errors, duplicates and replays before one exchange winner", async ({
  installation,
}) => {
  const { login } = await import("./management.js");
  const upstream = await upstreamOAuthFixture();
  const runtime = await consumerInstallation(installation);
  await runtime.server.stop();
  const server = installation.serve([
    "--origin",
    installation.url,
    "--dev-consumer-oauth",
    "--dev-upstream-oauth",
  ]);
  await server.ready();
  try {
    const one = await connectUpstream(
      installation,
      runtime.headers,
      upstream,
      "private",
    );
    const two = await connectUpstream(
      installation,
      runtime.headers,
      upstream,
      "work",
    );
    const a = await beginAttempt(installation, runtime.headers, upstream, one);
    const b = await beginAttempt(installation, runtime.headers, upstream, two);
    const count = upstream.traffic.filter((call) => {
      return call.path === "/token";
    }).length;
    const landing = await fetch(a.callback, {
      headers: { "Sec-Fetch-Site": "cross-site" },
    });
    expect(landing.status).toBe(200);
    expect(landing.headers.get("content-security-policy")).toContain(
      "frame-ancestors 'none'",
    );
    const freshSession = await login(installation.url);
    const badQueries = [
      `${a.callback.search}&state=duplicate`,
      `${a.callback.search}&unknown=1`,
      a.callback.search.replace(
        /iss=[^&]+/,
        "iss=https%3A%2F%2Fforeign.example",
      ),
      a.callback.search.replace(/&iss=[^&]+/, ""),
      `?state=${a.callback.searchParams.get("state")}&error=access_denied&iss=https%3A%2F%2Fforeign.example&error_description=provider-error-secret-canary`,
      a.callback.search.replace(
        a.callback.searchParams.get("state") ?? "",
        b.callback.searchParams.get("state") ?? "",
      ),
    ];
    for (const query of badQueries) {
      const response = await a.complete(query);
      expect(response.status).toBe(503);
      const responseText6 = await response.text();
      expect(responseText6).not.toContain("secret-canary");
    }
    for (const headers of [
      { ...a.headers, Cookie: runtime.cookie },
      { ...a.headers, Cookie: `${freshSession}; ${a.cookie}` },
      { ...a.headers, Cookie: `${runtime.cookie}; ${b.cookie}` },
    ]) {
      const response = await a.complete(a.callback.search, headers);
      expect(response.status).toBe(503);
    }
    for (const headers of [
      { ...a.headers, Origin: "https://foreign.example" },
      { ...a.headers, Origin: "null" },
      {
        Cookie: a.headers.Cookie,
        "Content-Type": "application/json",
        "X-Patchbay-Request": "1",
      },
      { ...a.headers, "Content-Type": "application/x-www-form-urlencoded" },
      { ...a.headers, "X-Patchbay-Request": "" },
      { ...a.headers, "Sec-Fetch-Site": "cross-site" },
    ]) {
      const response = await a.complete(a.callback.search, headers);
      expect(response.status).toBe(403);
    }
    expect(
      upstream.traffic.filter((call) => {
        return call.path === "/token";
      }),
    ).toHaveLength(count);
    const winners = await Promise.all([a.complete(), a.complete()]);
    expect(
      winners
        .map((response) => {
          return response.status;
        })
        .sort(),
    ).toEqual([200, 503]);
    const replay = await a.complete();
    expect(replay.status).toBe(503);
    expect(
      upstream.traffic.filter((call) => {
        return call.path === "/token";
      }),
    ).toHaveLength(count + 1);
    const cancelled = await fetch(
      `${installation.url}/api/management/v1/connections/${one.id}/oauth/cancel`,
      {
        method: "POST",
        headers: a.headers,
        body: JSON.stringify({ attemptId: a.attemptId }),
      },
    );
    expect(cancelled.status).toBe(200);
    const other = await b.complete();
    expect(other.status).toBe(200);
    const otherPreview = await other.json();
    const confirmed = await fetch(
      `${installation.url}/api/management/v1/connections/${two.id}/oauth/confirm`,
      {
        method: "POST",
        headers: b.headers,
        body: JSON.stringify({
          revision: two.revision,
          attemptId: otherPreview.attemptId,
          confirmUnverifiedAccount: true,
        }),
      },
    );
    expect(confirmed.status).toBe(200);
    const probe = await fetch(
      `${installation.url}/api/management/v1/connections/${one.id}/probe`,
      { method: "POST", headers: runtime.headers, body: "{}" },
    );
    expect(probe.status).toBe(200);
    expect(upstream.resource.calls.at(-1)?.authorization).toBe(
      "Bearer access-private-secret-canary",
    );
    await server.stop();
    expect(JSON.stringify(server.output())).not.toContain("secret-canary");
  } finally {
    await upstream.close();
    await server.stop();
  }
});

for (const failure of ["invalid", "lost"] as const) {
  test(`uncertain or ${failure} refresh requires reconnect without replay and preserves another grant`, async ({
    installation,
  }) => {
    const upstream = await upstreamOAuthFixture();
    const runtime = await consumerInstallation(installation);
    await runtime.server.stop();
    const serve = () => {
      return installation.serve([
        "--origin",
        installation.url,
        "--dev-consumer-oauth",
        "--dev-upstream-oauth",
      ]);
    };
    let server = serve();
    await server.ready();
    try {
      upstream.controls.expiresIn = 120;
      const one = await connectUpstream(
        installation,
        runtime.headers,
        upstream,
        "private",
      );
      upstream.controls.expiresIn = 3600;
      const two = await connectUpstream(
        installation,
        runtime.headers,
        upstream,
        "work",
      );
      await installation.advanceClock(65_000);
      upstream.controls.tokenMode = failure;
      const probe = (id: string) => {
        return fetch(
          `${installation.url}/api/management/v1/connections/${id}/probe`,
          {
            method: "POST",
            headers: runtime.headers,
            body: "{}",
          },
        );
      };
      const failed = await probe(one.id);
      expect(failed.status).toBe(503);
      const failureBody = await failed.text();
      expect(failureBody).toContain("CONNECTION_REAUTH_REQUIRED");
      expect(failureBody).not.toContain("secret-canary");
      const probeResponse7 = await probe(one.id);
      expect(probeResponse7.status).toBe(503);
      const probeResponse8 = await probe(two.id);
      expect(probeResponse8.status).toBe(200);
      await server.stop();
      server = serve();
      await server.ready();
      const probeResponse9 = await probe(one.id);
      expect(probeResponse9.status).toBe(503);
      expect(
        upstream.traffic.filter((call) => {
          return call.body.get("grant_type") === "refresh_token";
        }),
      ).toHaveLength(1);
      upstream.controls.tokenMode = "normal";
      const attempt = await beginAttempt(
        installation,
        runtime.headers,
        upstream,
        one,
      );
      const staged = await attempt.complete();
      expect(staged.status).toBe(200);
      const applied = await fetch(
        `${installation.url}/api/management/v1/connections/${one.id}/oauth/confirm`,
        {
          method: "POST",
          headers: attempt.headers,
          body: JSON.stringify({
            revision: one.revision,
            attemptId: attempt.attemptId,
            confirmUnverifiedAccount: true,
          }),
        },
      );
      expect(applied.status).toBe(200);
      const probeResponse10 = await probe(one.id);
      expect(probeResponse10.status).toBe(200);
      const probeResponse11 = await probe(two.id);
      expect(probeResponse11.status).toBe(200);
      expect(
        upstream.resource.calls
          .filter((call) => {
            return call.method === "tools/list";
          })
          .map((call) => {
            return call.authorization;
          }),
      ).toEqual([
        "Bearer access-work-secret-canary",
        "Bearer access-private-secret-canary",
        "Bearer access-work-secret-canary",
      ]);
    } finally {
      await upstream.close();
      await server.stop();
    }
  });
}

test("successful refresh omission retains its refresh token and reviewed scope evidence", async ({
  installation,
}) => {
  const upstream = await upstreamOAuthFixture();
  const runtime = await consumerInstallation(installation);
  await runtime.server.stop();
  const server = installation.serve([
    "--origin",
    installation.url,
    "--dev-consumer-oauth",
    "--dev-upstream-oauth",
  ]);
  await server.ready();
  try {
    upstream.controls.expiresIn = 120;
    const one = await connectUpstream(
      installation,
      runtime.headers,
      upstream,
      "private",
    );
    upstream.controls.omitRefresh = true;
    upstream.controls.omitScope = true;
    const probe = () => {
      return fetch(
        `${installation.url}/api/management/v1/connections/${one.id}/probe`,
        { method: "POST", headers: runtime.headers, body: "{}" },
      );
    };
    await installation.advanceClock(65_000);
    const probeResponse12 = await probe();
    expect(probeResponse12.status).toBe(200);
    await installation.advanceClock(65_000);
    const probeResponse13 = await probe();
    expect(probeResponse13.status).toBe(200);
    const requests = upstream.traffic.filter((call) => {
      return call.body.get("grant_type") === "refresh_token";
    });
    expect(requests).toHaveLength(2);
    expect(requests[0]?.body.get("refresh_token")).toBe(
      requests[1]?.body.get("refresh_token"),
    );
  } finally {
    await upstream.close();
    await server.stop();
  }
});

test("a grant without expiry remains usable after time passes and stops on upstream rejection", async ({
  installation,
}) => {
  const upstream = await upstreamOAuthFixture();
  const runtime = await consumerInstallation(installation);
  await runtime.server.stop();
  const server = installation.serve([
    "--origin",
    installation.url,
    "--dev-consumer-oauth",
    "--dev-upstream-oauth",
  ]);
  await server.ready();
  try {
    upstream.controls.omitExpiry = true;
    const one = await connectUpstream(
      installation,
      runtime.headers,
      upstream,
      "private",
    );
    const probe = () => {
      return fetch(
        `${installation.url}/api/management/v1/connections/${one.id}/probe`,
        {
          method: "POST",
          headers: runtime.headers,
          body: "{}",
        },
      );
    };
    await installation.advanceClock(24 * 60 * 60 * 1000);
    const usable = await probe();
    expect(usable.status).toBe(200);
    const status = await fetch(
      `${installation.url}/api/management/v1/connections/${one.id}/oauth`,
      {
        headers: runtime.headers,
      },
    );
    const safeStatus = await status.json();
    expect(safeStatus.grant.expiresAt).toBeNull();
    upstream.resource.controls.mode = "unauthorized";
    const rejected = await probe();
    expect(rejected.status).toBe(503);
    upstream.resource.controls.mode = "normal";
    const reconnect = await probe();
    expect(reconnect.status).toBe(503);
    expect(
      upstream.traffic.filter((call) => {
        return call.path === "/token";
      }),
    ).toHaveLength(1);
  } finally {
    await upstream.close();
    await server.stop();
  }
});

test("missing required staged scopes cannot replace the working grant through a direct confirmation", async ({
  installation,
}) => {
  const upstream = await upstreamOAuthFixture();
  const runtime = await consumerInstallation(installation);
  await runtime.server.stop();
  const server = installation.serve([
    "--origin",
    installation.url,
    "--dev-consumer-oauth",
    "--dev-upstream-oauth",
  ]);
  await server.ready();
  try {
    const one = await connectUpstream(
      installation,
      runtime.headers,
      upstream,
      "private",
    );
    upstream.controls.scope = "";
    const attempt = await beginAttempt(
      installation,
      runtime.headers,
      upstream,
      one,
    );
    const staged = await attempt.complete();
    expect(staged.status).toBe(200);
    const preview = await staged.json();
    expect(preview.requiredScopesMissing).toBe(true);
    const confirmation = await fetch(
      `${installation.url}/api/management/v1/connections/${one.id}/oauth/confirm`,
      {
        method: "POST",
        headers: attempt.headers,
        body: JSON.stringify({
          revision: one.revision,
          attemptId: attempt.attemptId,
          confirmUnverifiedAccount: true,
        }),
      },
    );
    expect(confirmation.status).toBe(503);
    const response = await fetch(
      `${installation.url}/api/management/v1/connections/${one.id}`,
      { headers: runtime.headers },
    );
    const after = await response.json();
    expect(after.revision).toBe(one.revision);
    const probe = await fetch(
      `${installation.url}/api/management/v1/connections/${one.id}/probe`,
      { method: "POST", headers: runtime.headers, body: "{}" },
    );
    expect(probe.status).toBe(200);
  } finally {
    await upstream.close();
    await server.stop();
  }
});

test("refresh cannot silently expand the reviewed grant scope", async ({
  installation,
}) => {
  const upstream = await upstreamOAuthFixture();
  const runtime = await consumerInstallation(installation);
  await runtime.server.stop();
  const server = installation.serve([
    "--origin",
    installation.url,
    "--dev-consumer-oauth",
    "--dev-upstream-oauth",
  ]);
  await server.ready();
  try {
    upstream.controls.expiresIn = 120;
    const one = await connectUpstream(
      installation,
      runtime.headers,
      upstream,
      "private",
    );
    upstream.controls.scope = "read write";
    await installation.advanceClock(65_000);
    const probe = await fetch(
      `${installation.url}/api/management/v1/connections/${one.id}/probe`,
      { method: "POST", headers: runtime.headers, body: "{}" },
    );
    expect(probe.status).toBe(503);
    const body = await probe.json();
    expect(body.error.code).toBe("CONNECTION_REAUTH_REQUIRED");
    expect(upstream.resource.calls).toHaveLength(0);
    expect(
      upstream.traffic.filter((call) => {
        return call.body.get("grant_type") === "refresh_token";
      }),
    ).toHaveLength(1);
  } finally {
    await upstream.close();
    await server.stop();
  }
});

test("OpenAPI fixed issuer and endpoints permit explicit S256 setup without metadata discovery", async ({
  installation,
}) => {
  const upstream = await upstreamOAuthFixture();
  const runtime = await consumerInstallation(installation);
  await runtime.server.stop();
  const server = installation.serve([
    "--origin",
    installation.url,
    "--dev-consumer-oauth",
    "--dev-upstream-oauth",
  ]);
  await server.ready();
  try {
    const {
      metadataEndpoint: _metadata,
      resourceMetadataEndpoint: _resource,
      ...setup
    } = upstream.setup("work");
    const work = await connectUpstream(
      installation,
      runtime.headers,
      upstream,
      "work",
      { adapter: "openapi" },
      { ...setup, pkceS256: true, issuerResponseParameterSupported: true },
    );
    expect(work.credential.configured).toBe(false);
    expect(
      upstream.traffic.some((call) => {
        return call.path === "/metadata" || call.path === "/resource-metadata";
      }),
    ).toBe(false);
    expect(
      upstream.traffic.filter((call) => {
        return call.path === "/token";
      }),
    ).toHaveLength(1);
  } finally {
    await upstream.close();
    await server.stop();
  }
});

for (const method of [
  "none",
  "client_secret_basic",
  "client_secret_post",
] as const) {
  test(`explicit MCP registration uses exact ${method} client authentication only during Owner setup`, async ({
    installation,
  }) => {
    const upstream = await upstreamOAuthFixture();
    const runtime = await consumerInstallation(installation);
    await runtime.server.stop();
    const server = installation.serve([
      "--origin",
      installation.url,
      "--dev-consumer-oauth",
      "--dev-upstream-oauth",
    ]);
    await server.ready();
    try {
      const {
        clientId: _id,
        clientSecret: _secret,
        ...base
      } = upstream.setup("work");
      const setup = {
        ...base,
        clientAuthMethod: method,
        registration: "dynamic",
        registrationEndpoint: {
          url: `${upstream.origin}/register`,
          network: "internal",
          allowLoopbackHttp: true,
        },
      };
      const work = await connectUpstream(
        installation,
        runtime.headers,
        upstream,
        "work",
        {},
        setup,
      );
      const probe = await fetch(
        `${installation.url}/api/management/v1/connections/${work.id}/probe`,
        { method: "POST", headers: runtime.headers, body: "{}" },
      );
      expect(probe.status).toBe(200);
      const token = upstream.traffic.find((call) => {
        return call.path === "/token";
      });
      if (method === "client_secret_basic") {
        expect(token?.authorization).toBe(
          `Basic ${Buffer.from("registered-client:registered-app-secret-canary").toString("base64")}`,
        );
        expect(token?.body.has("client_secret")).toBe(false);
      } else {
        expect(token?.authorization).toBe("");
        expect(token?.body.get("client_id")).toBe("registered-client");
        expect(token?.body.get("client_secret")).toBe(
          method === "none" ? null : "registered-app-secret-canary",
        );
      }
      expect(
        upstream.traffic.filter((call) => {
          return call.path === "/register";
        }),
      ).toHaveLength(1);
      expect(
        upstream.traffic.filter((call) => {
          return call.path === "/token";
        }),
      ).toHaveLength(1);
    } finally {
      await upstream.close();
      await server.stop();
    }
  });
}

test("derived OAuth endpoints need separate approval and metadata redirects or issuer substitution send no credentials", async ({
  installation,
}) => {
  const upstream = await upstreamOAuthFixture();
  const runtime = await consumerInstallation(installation);
  await runtime.server.stop();
  const server = installation.serve([
    "--origin",
    installation.url,
    "--dev-consumer-oauth",
    "--dev-upstream-oauth",
  ]);
  await server.ready();
  try {
    const one = await connectUpstream(
      installation,
      runtime.headers,
      upstream,
      "private",
    );
    const count = upstream.traffic.length;
    const setup = upstream.setup();
    for (const tokenEndpoint of [
      { url: `${upstream.origin}/token` },
      { ...setup.tokenEndpoint, url: "http://169.254.169.254/token" },
      { ...setup.tokenEndpoint, url: "http://2130706433/token" },
      { ...setup.tokenEndpoint, url: "http://[::ffff:127.0.0.1]/token" },
      { ...setup.tokenEndpoint, url: "http://[fd20:ce::254]/token" },
      { ...setup.tokenEndpoint, url: `${upstream.origin}/token?override=1` },
    ]) {
      const response = await fetch(
        `${installation.url}/api/management/v1/connections/${one.id}/oauth/setup`,
        {
          method: "POST",
          headers: runtime.headers,
          body: JSON.stringify({
            revision: one.revision,
            setup: { ...setup, tokenEndpoint },
          }),
        },
      );
      expect(response.status).toBe(400);
    }
    expect(upstream.traffic).toHaveLength(count);
    for (const mode of ["redirect", "issuer"]) {
      upstream.controls.metadataMode = mode;
      const response = await fetch(
        `${installation.url}/api/management/v1/connections/${one.id}/oauth/setup`,
        {
          method: "POST",
          headers: runtime.headers,
          body: JSON.stringify({ revision: one.revision, setup }),
        },
      );
      expect(response.status).toBe(503);
      const responseText14 = await response.text();
      expect(responseText14).not.toContain("secret-canary");
    }
    expect(
      upstream.traffic.filter((call) => {
        return call.path.startsWith("/forbidden");
      }),
    ).toHaveLength(0);
    expect(
      upstream.traffic
        .filter((call) => {
          return call.path === "/metadata";
        })
        .every((call) => {
          return !call.authorization && !call.cookie && !call.body.toString();
        }),
    ).toBe(true);
    expect(
      upstream.traffic.filter((call) => {
        return call.path === "/token";
      }),
    ).toHaveLength(1);
  } finally {
    await upstream.close();
    await server.stop();
  }
});

test("a rotated refresh that cannot be persisted is never replayed after restart", async ({
  installation,
}) => {
  const { tryCatch } = await import("@patchbay/utils");
  const upstream = await upstreamOAuthFixture();
  const runtime = await consumerInstallation(installation);
  await runtime.server.stop();
  const flags = [
    "--origin",
    installation.url,
    "--dev-consumer-oauth",
    "--dev-upstream-oauth",
  ];
  let server = installation.serve(flags);
  await server.ready();
  try {
    upstream.controls.expiresIn = 120;
    const one = await connectUpstream(
      installation,
      runtime.headers,
      upstream,
      "private",
      {},
      {
        ...upstream.setup("private"),
        clientId: `fixture-client-${"x".repeat(3000)}`,
        clientSecret: `app-secret-canary-${"x".repeat(3000)}`,
      },
    );
    const control = await connectUpstream(
      installation,
      runtime.headers,
      upstream,
      "control",
      {},
      {
        ...upstream.setup("control"),
        clientId: `fixture-client-${"x".repeat(3000)}`,
        clientSecret: `app-secret-canary-${"x".repeat(3000)}`,
      },
    );
    await installation.advanceClock(65_000);
    upstream.controls.largeRotation = true;
    upstream.controls.expiresIn = 3600;
    const controlProbe = () => {
      return fetch(
        `${installation.url}/api/management/v1/connections/${control.id}/probe`,
        { method: "POST", headers: runtime.headers, body: "{}" },
      );
    };
    const controlProbe15 = await controlProbe();
    expect(controlProbe15.status).toBe(200);
    await server.stop();
    server = installation.serve(flags);
    await server.ready();
    const controlProbe16 = await controlProbe();
    expect(controlProbe16.status).toBe(200);
    await server.stop();
    upstream.controls.largeRotation = true;
    server = installation.serve(flags, 32);
    await server.ready();
    const probe = () => {
      return fetch(
        `${installation.url}/api/management/v1/connections/${one.id}/probe`,
        { method: "POST", headers: runtime.headers, body: "{}" },
      );
    };
    const [error, response] = await tryCatch(probe);
    expect(error !== null || response?.status !== 200).toBe(true);
    const rotations = upstream.traffic.filter((call) => {
      return call.body.get("grant_type") === "refresh_token";
    });
    expect(rotations).toHaveLength(2);
    await server.stop();
    server = installation.serve(flags);
    await server.ready();
    const rejected = await probe();
    expect(rejected.status).toBe(503);
    const body = await rejected.text();
    expect(body).toContain("CONNECTION_REAUTH_REQUIRED");
    expect(
      upstream.traffic.filter((call) => {
        return call.body.get("grant_type") === "refresh_token";
      }),
    ).toHaveLength(2);
    const controlProbe17 = await controlProbe();
    expect(controlProbe17.status).toBe(200);
    expect(
      upstream.resource.calls.every((call) => {
        return call.authorization?.startsWith(
          "Bearer access-control-rotated-secret-canary",
        );
      }),
    ).toBe(true);
  } finally {
    await upstream.close();
    await server.stop();
  }
});

test("OAuth refresh commits before final native DNS and acknowledged disconnect prevents the invocation", async ({
  installation,
  page,
}) => {
  const { readFile, writeFile, unlink } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { controlledClient } = await import("./consumer-client.js");
  const upstream = await upstreamOAuthFixture();
  const runtime = await consumerInstallation(installation);
  await runtime.server.stop();
  upstream.resource.endpoint = upstream.resource.endpoint.replace(
    "127.0.0.1",
    "patchbay-upstream.test",
  );
  const counter = join(installation.directory, "oauth-dns-count");
  const hold = join(installation.directory, "oauth-dns-hold");
  const loader = join(installation.directory, "oauth-dns.mjs");
  await writeFile(counter, "0");
  await writeFile(
    loader,
    `import dns from "node:dns/promises";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { setTimeout } from "node:timers/promises";
const original = dns.lookup;
dns.lookup = async (hostname, options) => {
  if (hostname !== "patchbay-upstream.test") { return original(hostname, options); }
  const count = Number(readFileSync(${JSON.stringify(counter)}, "utf8")) + 1;
  writeFileSync(${JSON.stringify(counter)}, String(count));
  while (count === 4 && existsSync(${JSON.stringify(hold)})) { await setTimeout(10); }
  return [{ address: "127.0.0.1", family: 4 }];
}; syncBuiltinESMExports();`,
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
      "--dev-consumer-oauth",
      "--dev-upstream-oauth",
    ],
    false,
    undefined,
    { NODE_OPTIONS: `--import ${loader}` },
  );
  await server.ready();
  const client = await controlledClient(installation.url);
  try {
    upstream.controls.expiresIn = 120;
    const one = await connectUpstream(
      installation,
      runtime.headers,
      upstream,
      "private",
    );
    const group = await runtime.group("Final OAuth gate");
    const granted = await fetch(
      `${installation.url}/api/management/v1/access-groups/${group.id}/grants/${one.id}`,
      {
        method: "PUT",
        headers: runtime.headers,
        body: JSON.stringify({ revision: group.revision, mode: "all" }),
      },
    );
    expect(granted.status).toBe(200);
    const tokens = await client.enroll(page, group.resource, group.password);
    const search = await upstreamRpc(
      group.resource,
      tokens.access_token,
      "patchbay.search",
    );
    const item = search.result.structuredContent.items[0];
    await installation.advanceClock(65_000);
    upstream.controls.expiresIn = 3600;
    await writeFile(counter, "0");
    await writeFile(hold, "hold final native DNS");
    const pending = upstreamRpc(
      group.resource,
      tokens.access_token,
      "patchbay.call",
      {
        connectionId: one.id,
        toolId: item.toolId,
        definitionFingerprint: item.definitionFingerprint,
        arguments: { query: "safe" },
      },
    );
    const fileContents18 = await readFile(counter, "utf8");
    await expect
      .poll(async () => {
        return Number(fileContents18);
      })
      .toBe(4);
    expect(
      upstream.traffic.filter((call) => {
        return call.body.get("grant_type") === "refresh_token";
      }),
    ).toHaveLength(1);
    const disconnected = await fetch(
      `${installation.url}/api/management/v1/connections/${one.id}/oauth/disconnect`,
      {
        method: "POST",
        headers: runtime.headers,
        body: JSON.stringify({ revision: one.revision }),
      },
    );
    expect(disconnected.status).toBe(200);
    await unlink(hold);
    const denied = await pending;
    expect(denied.error).toBeDefined();
    expect(
      upstream.resource.calls.filter((call) => {
        return call.method === "tools/call";
      }),
    ).toHaveLength(0);
  } finally {
    await unlink(hold).catch(() => {
      return undefined;
    });
    await client.close();
    await upstream.close();
    await server.stop();
  }
});

for (const rejection of [
  "unauthorized",
  "forbidden",
  "rate-limited",
  "reset",
] as const) {
  test(`upstream OAuth ${rejection} invocation is never refreshed, retried or sent to consent`, async ({
    installation,
    page,
  }) => {
    const { controlledClient } = await import("./consumer-client.js");
    const upstream = await upstreamOAuthFixture();
    const runtime = await consumerInstallation(installation);
    await runtime.server.stop();
    const server = installation.serve([
      "--origin",
      installation.url,
      "--dev-consumer-oauth",
      "--dev-upstream-oauth",
    ]);
    await server.ready();
    const client = await controlledClient(installation.url);
    try {
      const one = await connectUpstream(
        installation,
        runtime.headers,
        upstream,
        "private",
      );
      const group = await runtime.group("No OAuth retry");
      const granted = await fetch(
        `${installation.url}/api/management/v1/access-groups/${group.id}/grants/${one.id}`,
        {
          method: "PUT",
          headers: runtime.headers,
          body: JSON.stringify({ revision: group.revision, mode: "all" }),
        },
      );
      expect(granted.status).toBe(200);
      const tokens = await client.enroll(page, group.resource, group.password);
      const search = await upstreamRpc(
        group.resource,
        tokens.access_token,
        "patchbay.search",
      );
      const item = search.result.structuredContent.items[0];
      upstream.resource.controls.callMode = rejection;
      const args = {
        connectionId: one.id,
        toolId: item.toolId,
        definitionFingerprint: item.definitionFingerprint,
        arguments: { query: "safe" },
      };
      const result = await upstreamRpc(
        group.resource,
        tokens.access_token,
        "patchbay.call",
        args,
      );
      expect(result.error?.data.mayHaveExecuted).toBe(true);
      expect(JSON.stringify(result)).not.toContain("secret-canary");
      if (rejection === "unauthorized" || rejection === "forbidden") {
        const denied = await upstreamRpc(
          group.resource,
          tokens.access_token,
          "patchbay.call",
          args,
        );
        expect(denied.error?.data.code).toBe("CONNECTION_REAUTH_REQUIRED");
      }
      expect(
        upstream.resource.calls.filter((call) => {
          return call.method === "tools/call";
        }),
      ).toHaveLength(1);
      expect(
        upstream.traffic.filter((call) => {
          return call.path === "/authorize" || call.path === "/token";
        }),
      ).toHaveLength(2);
      expect(
        upstream.traffic.filter((call) => {
          return call.path === "/register";
        }),
      ).toHaveLength(0);
      const activity = await fetch(
        `${installation.url}/api/management/v1/activity`,
        { headers: runtime.headers },
      );
      const activityText19 = await activity.text();
      expect(activityText19).not.toContain("secret-canary");
    } finally {
      await client.close();
      await upstream.close();
      await server.stop();
    }
  });
}

for (const staleRequest of ["invocation", "probe"] as const) {
  test(`a late old-token ${staleRequest} rejection cannot disable a committed refresh`, async ({
    installation,
    page,
  }) => {
    const { controlledClient } = await import("./consumer-client.js");
    const upstream = await upstreamOAuthFixture();
    const runtime = await consumerInstallation(installation);
    await runtime.server.stop();
    const flags = [
      "--origin",
      installation.url,
      "--dev-consumer-oauth",
      "--dev-upstream-oauth",
    ];
    let server = installation.serve(flags);
    await server.ready();
    const client = await controlledClient(installation.url);
    try {
      upstream.controls.expiresIn = 120;
      const one = await connectUpstream(
        installation,
        runtime.headers,
        upstream,
        "private",
      );
      upstream.controls.expiresIn = 3600;
      const other = await connectUpstream(
        installation,
        runtime.headers,
        upstream,
        "work",
      );
      const group = await runtime.group("Old rejection after refresh");
      const granted = await fetch(
        `${installation.url}/api/management/v1/access-groups/${group.id}/grants/${one.id}`,
        {
          method: "PUT",
          headers: runtime.headers,
          body: JSON.stringify({ revision: group.revision, mode: "all" }),
        },
      );
      expect(granted.status).toBe(200);
      const tokens = await client.enroll(page, group.resource, group.password);
      const search = await upstreamRpc(
        group.resource,
        tokens.access_token,
        "patchbay.search",
      );
      const item = search.result.structuredContent.items[0];
      const probe = (id: string) => {
        return fetch(
          `${installation.url}/api/management/v1/connections/${id}/probe`,
          {
            method: "POST",
            headers: runtime.headers,
            body: "{}",
          },
        );
      };
      const oldAuthorization = "Bearer access-private-secret-canary";
      const oldMethod =
        staleRequest === "invocation" ? "tools/call" : "server/discover";
      const before = upstream.resource.calls.filter((call) => {
        return (
          call.method === oldMethod && call.authorization === oldAuthorization
        );
      }).length;
      upstream.resource.controls.heldAuthRejection = {
        authorization: oldAuthorization,
        method: oldMethod,
        status: staleRequest === "invocation" ? 401 : 403,
      };
      const pending =
        staleRequest === "invocation"
          ? upstreamRpc(group.resource, tokens.access_token, "patchbay.call", {
              connectionId: one.id,
              toolId: item.toolId,
              definitionFingerprint: item.definitionFingerprint,
              arguments: { query: "safe" },
            })
          : probe(one.id);
      await expect
        .poll(() => {
          return upstream.resource.calls.filter((call) => {
            return (
              call.method === oldMethod &&
              call.authorization === oldAuthorization
            );
          }).length;
        })
        .toBe(before + 1);
      await installation.advanceClock(65_000);
      const rotated = await probe(one.id);
      expect(rotated.status).toBe(200);
      expect(
        upstream.traffic.filter((call) => {
          return call.body.get("grant_type") === "refresh_token";
        }),
      ).toHaveLength(1);
      upstream.resource.release();
      const rejected = await pending;
      if (staleRequest === "invocation") {
        expect(rejected.error?.data.mayHaveExecuted).toBe(true);
      } else {
        expect(rejected.status).toBe(503);
      }
      const usable = await probe(one.id);
      expect(usable.status).toBe(200);
      const independent = await probe(other.id);
      expect(independent.status).toBe(200);
      await server.stop();
      server = installation.serve(flags);
      await server.ready();
      const restarted = await probe(one.id);
      expect(restarted.status).toBe(200);
      expect(
        upstream.traffic.filter((call) => {
          return call.body.get("grant_type") === "refresh_token";
        }),
      ).toHaveLength(1);
    } finally {
      upstream.resource.release();
      await client.close();
      await upstream.close();
      await server.stop();
    }
  });
}

test("shutdown aborts a held OAuth refresh within its five-second grace and restart cannot replay it", async ({
  installation,
}) => {
  const { tryCatch } = await import("@patchbay/utils");
  const upstream = await upstreamOAuthFixture();
  const runtime = await consumerInstallation(installation);
  await runtime.server.stop();
  const flags = [
    "--origin",
    installation.url,
    "--dev-consumer-oauth",
    "--dev-upstream-oauth",
  ];
  let server = installation.serve(flags);
  await server.ready();
  try {
    upstream.controls.expiresIn = 120;
    const one = await connectUpstream(
      installation,
      runtime.headers,
      upstream,
      "private",
    );
    await installation.advanceClock(65_000);
    upstream.controls.holdToken = true;
    const probe = () => {
      return fetch(
        `${installation.url}/api/management/v1/connections/${one.id}/probe`,
        { method: "POST", headers: runtime.headers, body: "{}" },
      );
    };
    const pending = tryCatch(probe);
    await expect
      .poll(() => {
        return upstream.held.length;
      })
      .toBe(1);
    const started = Date.now();
    await server.stop();
    expect(Date.now() - started).toBeLessThan(6500);
    await pending;
    upstream.release();
    upstream.controls.holdToken = false;
    server = installation.serve(flags);
    await server.ready();
    const probeResponse20 = await probe();
    expect(probeResponse20.status).toBe(503);
    expect(
      upstream.traffic.filter((call) => {
        return call.body.get("grant_type") === "refresh_token";
      }),
    ).toHaveLength(1);
  } finally {
    upstream.release();
    await upstream.close();
    await server.stop();
  }
});

test("upstream callback rejects duplicate wire Host before rendering its landing page", async ({
  installation,
}) => {
  const { request } = await import("node:http");
  const { readHttpResponse } = await import("./http.js");
  const runtime = await consumerInstallation(installation);
  const response = await new Promise<Response>((resolve, reject) => {
    const outgoing = request(
      `${installation.url}/api/upstream/oauth/callback/${"a".repeat(64)}`,
      {
        headers: [
          "Host",
          new URL(installation.url).host,
          "Host",
          new URL(installation.url).host,
        ],
      },
      (incoming) => {
        readHttpResponse(incoming).then(resolve, reject);
      },
    );
    outgoing.on("error", reject);
    outgoing.end();
  });
  expect(response.status).toBe(403);
  await runtime.server.stop();
});

for (const change of ["app", "rename", "owner"] as const) {
  test(`${change} change while code exchange is held cannot apply stale staged credentials`, async ({
    installation,
  }) => {
    const { password, identifier } = await import("./management.js");
    const upstream = await upstreamOAuthFixture();
    const runtime = await consumerInstallation(installation);
    await runtime.server.stop();
    const server = installation.serve([
      "--origin",
      installation.url,
      "--dev-consumer-oauth",
      "--dev-upstream-oauth",
    ]);
    await server.ready();
    try {
      const one = await connectUpstream(
        installation,
        runtime.headers,
        upstream,
        "private",
      );
      const attempt = await beginAttempt(
        installation,
        runtime.headers,
        upstream,
        one,
      );
      upstream.controls.holdToken = true;
      const pending = attempt.complete();
      await expect
        .poll(() => {
          return upstream.held.length;
        })
        .toBe(1);
      let headers = runtime.headers;
      if (change === "app") {
        const changed = await fetch(
          `${installation.url}/api/management/v1/connections/${one.id}/oauth/setup`,
          {
            method: "POST",
            headers,
            body: JSON.stringify({
              revision: one.revision,
              setup: {
                ...upstream.setup("work"),
                appId: "replacement-app",
                clientId: "replacement-client",
              },
            }),
          },
        );
        expect(changed.status).toBe(200);
      } else if (change === "rename") {
        const changed = await fetch(
          `${installation.url}/api/management/v1/connections/${one.id}`,
          {
            method: "PATCH",
            headers,
            body: JSON.stringify({
              revision: one.revision,
              name: "Renamed",
              providerName: "Controlled OAuth",
              endpoint: upstream.resource.endpoint,
              network: "internal",
              allowPlaintextCredentials: true,
              protocolVersion: "2026-07-28",
              credential: { type: "oauth" },
            }),
          },
        );
        expect(changed.status).toBe(200);
      } else {
        const changed = await fetch(
          `${installation.url}/api/management/v1/owner/change`,
          {
            method: "POST",
            headers,
            body: JSON.stringify({
              identifier,
              password: "replacement-owner-password-canary",
              currentPassword: password,
            }),
          },
        );
        expect(changed.status).toBe(200);
        const login = await fetch(
          `${installation.url}/api/auth/sign-in/email`,
          {
            method: "POST",
            headers: browserHeaders(installation.url),
            body: JSON.stringify({
              email: identifier,
              password: "replacement-owner-password-canary",
            }),
          },
        );
        expect(login.status).toBe(200);
        const cookie = login.headers
          .getSetCookie()
          .map((entry) => {
            return entry.split(";")[0];
          })
          .join("; ");
        headers = browserHeaders(installation.url, cookie);
      }
      upstream.release();
      upstream.controls.holdToken = false;
      const rejected = await pending;
      expect(rejected.status).toBe(
        change === "owner" ? 401 : change === "rename" ? 409 : 503,
      );
      const confirmation = await fetch(
        `${installation.url}/api/management/v1/connections/${one.id}/oauth/confirm`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            revision: one.revision,
            attemptId: attempt.attemptId,
            confirmUnverifiedAccount: true,
          }),
        },
      );
      expect(confirmation.ok).toBe(false);
      const probe = await fetch(
        `${installation.url}/api/management/v1/connections/${one.id}/probe`,
        { method: "POST", headers, body: "{}" },
      );
      expect(probe.status).toBe(200);
      expect(upstream.resource.calls.at(-1)?.authorization).toBe(
        "Bearer access-private-secret-canary",
      );
      expect(
        upstream.traffic.filter((call) => {
          return call.path === "/token";
        }),
      ).toHaveLength(2);
    } finally {
      upstream.release();
      await upstream.close();
      await server.stop();
    }
  });
}

for (const mode of ["oversize", "redirect", "invalid", "lost"] as const) {
  test(`safe ${mode} code exchange preserves the previous grant and cannot replay the code`, async ({
    installation,
  }) => {
    const upstream = await upstreamOAuthFixture();
    const runtime = await consumerInstallation(installation);
    await runtime.server.stop();
    const server = installation.serve([
      "--origin",
      installation.url,
      "--dev-consumer-oauth",
      "--dev-upstream-oauth",
    ]);
    await server.ready();
    try {
      const one = await connectUpstream(
        installation,
        runtime.headers,
        upstream,
        "private",
      );
      const attempt = await beginAttempt(
        installation,
        runtime.headers,
        upstream,
        one,
      );
      upstream.controls.tokenMode = mode;
      const response = await attempt.complete();
      expect(response.status).toBe(503);
      const responseText21 = await response.text();
      expect(responseText21).not.toContain("secret-canary");
      const attemptComplete22 = await attempt.complete();
      expect(attemptComplete22.status).toBe(503);
      expect(
        upstream.traffic.filter((call) => {
          return call.path === "/token";
        }),
      ).toHaveLength(2);
      expect(
        upstream.traffic.some((call) => {
          return call.path.startsWith("/forbidden");
        }),
      ).toBe(false);
      const probe = await fetch(
        `${installation.url}/api/management/v1/connections/${one.id}/probe`,
        { method: "POST", headers: runtime.headers, body: "{}" },
      );
      expect(probe.status).toBe(200);
      expect(upstream.resource.calls.at(-1)?.authorization).toBe(
        "Bearer access-private-secret-canary",
      );
    } finally {
      await upstream.close();
      await server.stop();
    }
  });
}

test("replacement, provider denial, expiry, logout and Owner recovery invalidate pending attempts without changing working grants", async ({
  installation,
}) => {
  const { identifier, login } = await import("./management.js");
  const upstream = await upstreamOAuthFixture();
  const runtime = await consumerInstallation(installation);
  await runtime.server.stop();
  const flags = [
    "--origin",
    installation.url,
    "--dev-consumer-oauth",
    "--dev-upstream-oauth",
  ];
  let server = installation.serve(flags);
  await server.ready();
  try {
    const one = await connectUpstream(
      installation,
      runtime.headers,
      upstream,
      "private",
    );
    const old = await beginAttempt(
      installation,
      runtime.headers,
      upstream,
      one,
    );
    const denial = await beginAttempt(
      installation,
      runtime.headers,
      upstream,
      one,
    );
    const oldComplete23 = await old.complete();
    expect(oldComplete23.status).toBe(503);
    const denied = `?state=${denial.callback.searchParams.get("state")}&error=access_denied&iss=${encodeURIComponent(upstream.origin)}&error_description=provider-error-secret-canary&error_uri=https%3A%2F%2Fforeign.example`;
    const denialResponse = await denial.complete(denied);
    expect(denialResponse.status).toBe(503);
    const denialResponseText24 = await denialResponse.text();
    expect(denialResponseText24).not.toContain("secret-canary");
    const denialComplete25 = await denial.complete();
    expect(denialComplete25.status).toBe(503);
    const expired = await beginAttempt(
      installation,
      runtime.headers,
      upstream,
      one,
    );
    await installation.advanceClock(601_000);
    const expiredComplete26 = await expired.complete();
    expect(expiredComplete26.status).toBe(503);
    const loggedOut = await beginAttempt(
      installation,
      runtime.headers,
      upstream,
      one,
    );
    const logout = await fetch(`${installation.url}/api/auth/sign-out`, {
      method: "POST",
      headers: runtime.headers,
      body: "{}",
    });
    expect(logout.status).toBe(200);
    const loggedOutComplete27 = await loggedOut.complete();
    expect(loggedOutComplete27.status).toBe(401);
    const freshCookie = await login(installation.url);
    const freshHeaders = browserHeaders(installation.url, freshCookie);
    const loggedOutComplete28 = await loggedOut.complete(
      loggedOut.callback.search,
      {
        ...freshHeaders,
        Cookie: `${freshCookie}; ${loggedOut.cookie}`,
      },
    );
    expect(loggedOutComplete28.status).toBe(503);
    const recovered = await beginAttempt(
      installation,
      freshHeaders,
      upstream,
      one,
    );
    await server.stop();
    const recovery = await installation
      .launch(
        [
          "owner",
          "recover",
          "--data-dir",
          installation.dataDir,
          "--identifier",
          identifier,
          "--yes",
          "--password-stdin",
          "--json",
        ],
        false,
        "recovered-owner-password-canary",
      )
      .result();
    expect(recovery.code, recovery.stderr).toBe(0);
    server = installation.serve(flags);
    await server.ready();
    const recoveredComplete29 = await recovered.complete();
    expect(recoveredComplete29.status).toBe(401);
    const ownerLogin = await fetch(
      `${installation.url}/api/auth/sign-in/email`,
      {
        method: "POST",
        headers: browserHeaders(installation.url),
        body: JSON.stringify({
          email: identifier,
          password: "recovered-owner-password-canary",
        }),
      },
    );
    expect(ownerLogin.status).toBe(200);
    const cookie = ownerLogin.headers
      .getSetCookie()
      .map((entry) => {
        return entry.split(";")[0];
      })
      .join("; ");
    const probe = await fetch(
      `${installation.url}/api/management/v1/connections/${one.id}/probe`,
      {
        method: "POST",
        headers: browserHeaders(installation.url, cookie),
        body: "{}",
      },
    );
    expect(probe.status).toBe(200);
    expect(upstream.resource.calls.at(-1)?.authorization).toBe(
      "Bearer access-private-secret-canary",
    );
    expect(
      upstream.traffic.filter((call) => {
        return call.path === "/token";
      }),
    ).toHaveLength(1);
  } finally {
    await upstream.close();
    await server.stop();
  }
});

test("HTTP upstream OAuth requires explicit loopback development even with fixed HTTPS provider endpoints", async ({
  installation,
}) => {
  const upstream = await upstreamOAuthFixture();
  const runtime = await consumerInstallation(installation);
  try {
    const created = await fetch(
      `${installation.url}/api/management/v1/connections`,
      {
        method: "POST",
        headers: runtime.headers,
        body: JSON.stringify({
          name: "HTTPS provider",
          providerName: "Controlled OAuth",
          adapter: "openapi",
          endpoint: upstream.resource.endpoint,
          network: "internal",
          allowPlaintextCredentials: true,
          protocolVersion: "2026-07-28",
          credential: { type: "oauth" },
        }),
      },
    );
    const one = await created.json();
    const issuer = upstream.origin.replace("http:", "https:");
    const setup = {
      appId: "app",
      issuer,
      pkceS256: true,
      authorizationEndpoint: {
        url: `${issuer}/authorize`,
        network: "internal",
      },
      tokenEndpoint: { url: `${issuer}/token`, network: "internal" },
      clientId: "app",
      clientSecret: "app-secret-canary",
      clientAuthMethod: "client_secret_post",
      scopes: ["read"],
    };
    const response = await fetch(
      `${installation.url}/api/management/v1/connections/${one.id}/oauth/setup`,
      {
        method: "POST",
        headers: runtime.headers,
        body: JSON.stringify({ revision: one.revision, setup }),
      },
    );
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.error.code).toBe("UPSTREAM_OAUTH_HTTPS_REQUIRED");
    expect(upstream.traffic).toHaveLength(0);
  } finally {
    await upstream.close();
    await runtime.server.stop();
  }
});

test("local disconnect erases grant and saved app credentials without remote revocation", async ({
  installation,
}) => {
  const upstream = await upstreamOAuthFixture();
  const runtime = await consumerInstallation(installation);
  await runtime.server.stop();
  const server = installation.serve([
    "--origin",
    installation.url,
    "--dev-consumer-oauth",
    "--dev-upstream-oauth",
  ]);
  await server.ready();
  try {
    const one = await connectUpstream(
      installation,
      runtime.headers,
      upstream,
      "private",
    );
    const response = await fetch(
      `${installation.url}/api/management/v1/connections/${one.id}/oauth/disconnect`,
      {
        method: "POST",
        headers: runtime.headers,
        body: JSON.stringify({ revision: one.revision }),
      },
    );
    expect(response.status).toBe(200);
    const receipt = await response.json();
    expect(receipt.remoteRevocation).toBe("not-requested");
    const status = await fetch(
      `${installation.url}/api/management/v1/connections/${one.id}/oauth`,
      { headers: runtime.headers },
    );
    const body = await status.json();
    expect(body.configured).toBe(false);
    const start = await fetch(
      `${installation.url}/api/management/v1/connections/${one.id}/oauth/start`,
      {
        method: "POST",
        headers: runtime.headers,
        body: JSON.stringify({ revision: receipt.revision }),
      },
    );
    expect(start.status).toBe(503);
    expect(
      upstream.traffic.filter((call) => {
        return call.path === "/token";
      }),
    ).toHaveLength(1);
  } finally {
    await upstream.close();
    await server.stop();
  }
});
