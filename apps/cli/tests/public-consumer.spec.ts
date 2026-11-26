import { builtInPatchbayConnection } from "@patchbay/contracts";
import { controlledClient } from "./consumer-client.js";
import { consumerInstallation, initialize } from "./consumer-installation.js";
import { createInstallation, expect, test } from "./installation.js";
import { identifier, password } from "./management.js";
import { createTlsProxy } from "./tls-proxy.js";
import { upstreamFixture } from "./upstream.js";

test("restricted public ingress exposes one group while an existing private client continues", async ({
  installation,
  page,
}) => {
  const app = await consumerInstallation(installation);
  const group = await app.group("Public Grok group");
  const other = await app.group("Private group");
  const client = await controlledClient(app.origin);
  const publicPort = await createInstallation();
  const proxy = await createTlsProxy(
    publicPort.directory,
    publicPort.url,
    "127.0.0.1",
  );
  try {
    const tokens = await client.enroll(page, group.resource, group.password);
    expect((await initialize(group.resource, tokens.access_token)).status).toBe(
      200,
    );
    await app.server.stop();
    const server = installation.serve([
      "--origin",
      app.origin,
      "--dev-consumer-oauth",
      "--public-origin",
      proxy.origin,
      "--public-access-group",
      group.id,
      "--public-port",
      String(publicPort.port),
    ]);
    await server.ready();
    const resource = `${proxy.origin}/mcp/${group.id}`;
    const response = await proxy.request(`/mcp/${group.id}`);
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain(
      `${proxy.origin}/.well-known/oauth-protected-resource/mcp/${group.id}`,
    );
    const metadata = await proxy.request(
      `/.well-known/oauth-protected-resource/mcp/${group.id}`,
    );
    expect(metadata.status).toBe(200);
    expect(await metadata.json()).toMatchObject({
      resource,
      authorization_servers: [`${proxy.origin}/oauth`],
    });
    for (const path of [
      "/",
      "/login",
      "/connections",
      "/settings",
      "/health/ready",
      "/api/installation/status",
      "/api/management/v1/access-groups",
      "/api/auth/get-session",
      `/mcp/${other.id}`,
      `/.well-known/oauth-protected-resource/mcp/${other.id}`,
      "/assets/other.js",
    ]) {
      const denied = await proxy.request(path, {
        headers: {
          Authorization: `Bearer ${tokens.access_token}`,
          "X-Forwarded-Host": new URL(app.origin).host,
        },
      });
      expect(denied.status, path).toBe(404);
    }
    for (const asset of ["consumer.js", "consumer.css"]) {
      expect((await proxy.request(`/assets/${asset}`)).status).toBe(200);
    }
    expect((await initialize(group.resource, tokens.access_token)).status).toBe(
      200,
    );
    const refreshed = await client.refresh(
      tokens.refresh_token,
      group.resource,
    );
    expect(refreshed.status).toBe(200);
    expect(await app.authorizations(group.id)).toHaveLength(1);
    await page.goto(`${app.origin}/login`);
    await page.getByLabel("Email", { exact: true }).fill(identifier);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(`${app.origin}/connections`);
    await page.goto(`${app.origin}/access-groups/${group.id}`);
    await expect(page.getByText(resource, { exact: true })).toBeVisible();
    if (process.env.PATCHBAY_PUBLIC_QA_PATH) {
      await page.screenshot({
        path: process.env.PATCHBAY_PUBLIC_QA_PATH,
        fullPage: true,
      });
    }
  } finally {
    await client.close();
    await proxy.close();
    await publicPort.dispose();
  }
});

test("public OAuth uses the selected group, preserves private cookies and follows live policy and revocation", async ({
  installation,
  browser,
}) => {
  test.setTimeout(60_000);
  const app = await consumerInstallation(installation);
  const group = await app.group("Public Grok group");
  const other = await app.group("Private only");
  const upstream = await upstreamFixture();
  const publicPort = await createInstallation();
  const proxy = await createTlsProxy(
    publicPort.directory,
    publicPort.url,
    "127.0.0.1",
  );
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await context.newPage();
  const privateClient = await controlledClient(app.origin, "Private reader");
  const send: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const registration = url.pathname === "/oauth/register";
    let body = request.body ? await request.text() : undefined;
    if (registration) {
      const metadata = JSON.parse(body ?? "{}");
      delete metadata.application_type;
      metadata.logo_uri = "https://client-logo.example.test/logo.svg";
      metadata.redirect_uris.unshift(
        "https://hosted-client.example.test/callback",
      );
      body = JSON.stringify(metadata);
    }
    const response = await proxy.request(url.pathname + url.search, {
      method: request.method,
      headers: Object.fromEntries(request.headers),
      ...(body === undefined ? {} : { body }),
    });
    if (registration && response.status === 201) {
      const receipt = await response.clone().json();
      expect(receipt.application_type).toBe("native");
      expect(receipt.client_secret).toBeUndefined();
      expect(receipt.logo_uri).toBeUndefined();
    }
    return response;
  };
  let publicClient: Awaited<ReturnType<typeof controlledClient>> | undefined;
  try {
    const created = await fetch(`${app.origin}/api/management/v1/connections`, {
      method: "POST",
      headers: app.headers,
      body: JSON.stringify({
        name: "Public reader source",
        providerName: "Memories",
        endpoint: upstream.endpoint,
        network: "internal",
        allowPlaintextCredentials: true,
        protocolVersion: "2026-07-28",
        credential: { type: "bearer", secret: "public-reader-secret-canary" },
      }),
    });
    expect(created.status).toBe(200);
    const connection = await created.json();
    const probed = await fetch(
      `${app.origin}/api/management/v1/connections/${connection.id}/probe`,
      { method: "POST", headers: app.headers },
    );
    expect(probed.status).toBe(200);
    const grant = await fetch(
      `${app.origin}/api/management/v1/access-groups/${group.id}/grants/${connection.id}`,
      {
        method: "PUT",
        headers: app.headers,
        body: JSON.stringify({ revision: group.revision, mode: "all" }),
      },
    );
    expect(grant.status).toBe(200);
    const privateTokens = await privateClient.enroll(
      page,
      group.resource,
      group.password,
    );
    const privateCookies = await context.cookies(app.origin);
    await app.server.stop();
    const flags = [
      "--origin",
      app.origin,
      "--dev-consumer-oauth",
      "--public-origin",
      proxy.origin,
      "--public-access-group",
      group.id,
      "--public-port",
      String(publicPort.port),
    ];
    let server = installation.serve(flags);
    await server.ready();
    const resource = `${proxy.origin}/mcp/${group.id}`;
    publicClient = await controlledClient(
      proxy.origin,
      "Public reader",
      "none",
      true,
      "mcp offline_access",
      send,
    );
    const otherAttempt = publicClient.authorization(
      `${proxy.origin}/mcp/${other.id}`,
    );
    expect(
      (
        await proxy.request(
          new URL(otherAttempt.url).pathname + new URL(otherAttempt.url).search,
        )
      ).status,
    ).toBe(400);
    const publicTokens = await publicClient.enroll(
      page,
      resource,
      group.password,
    );
    const cookiesAfter = await context.cookies(app.origin);
    for (const cookie of privateCookies) {
      expect(
        cookiesAfter.find((item) => item.name === cookie.name)?.value,
      ).toBe(cookie.value);
    }
    expect(
      cookiesAfter.filter(
        (cookie) => !privateCookies.some((item) => item.name === cookie.name),
      ),
    ).toEqual(
      expect.arrayContaining([expect.objectContaining({ secure: true })]),
    );
    const rpc = async (token: string, name: string, args: unknown) => {
      const response = await proxy.request(`/mcp/${group.id}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          Authorization: `Bearer ${token}`,
          "MCP-Protocol-Version": "2025-06-18",
          "User-Agent": "PublicActivityClient/1.0",
          "X-Forwarded-For": "203.0.113.17",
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
      const json = response.headers
        .get("content-type")
        ?.includes("text/event-stream")
        ? text
            .split("\n")
            .filter((line) => line.startsWith("data:"))
            .map((line) => line.slice(5))
            .join("\n")
        : text;
      return JSON.parse(json);
    };
    const search = await rpc(publicTokens.access_token, "patchbay.search", {
      query: "search",
    });
    expect(search.result.structuredContent.items).toHaveLength(1);
    const item = search.result.structuredContent.items[0];
    const call = await rpc(publicTokens.access_token, "patchbay.call", {
      connectionId: item.connectionId,
      toolId: item.toolId,
      definitionFingerprint: item.definitionFingerprint,
      arguments: { query: "invoice" },
    });
    expect(call.result.content).toEqual([
      { type: "text", text: "Selected account result" },
    ]);
    const activity = await fetch(`${app.origin}/api/management/v1/activity`, {
      headers: app.headers,
    });
    expect(activity.status).toBe(200);
    const history = await activity.json();
    expect(history.items).toHaveLength(1);
    expect(history.items[0]).toMatchObject({
      clientIpAddress: "127.0.0.1",
      clientUserAgent: "PublicActivityClient/1.0",
      outcome: "success",
    });
    expect(
      upstream.calls.filter((entry) => entry.method === "tools/call"),
    ).toHaveLength(1);
    const upstreamRequests = upstream.calls.length;
    const shortcuts = await rpc(publicTokens.access_token, "patchbay.search", {
      query: "Patchbay skills",
    });
    const listId = builtInPatchbayConnection.shortcutList.id;
    expect(shortcuts.result.structuredContent.items).toMatchObject([
      {
        toolId: builtInPatchbayConnection.shortcutGet.id,
        toolName: "skills.get",
      },
      { toolId: listId, toolName: "skills.list" },
    ]);
    const target = {
      connectionId: builtInPatchbayConnection.id,
      toolId: listId,
    };
    const described = await rpc(
      publicTokens.access_token,
      "patchbay.describe",
      target,
    );
    const catalog = await rpc(publicTokens.access_token, "patchbay.call", {
      ...target,
      definitionFingerprint:
        described.result.structuredContent.definitionFingerprint,
      arguments: {},
    });
    expect(catalog.result.structuredContent).toMatchObject({
      groupId: group.id,
      complete: true,
      entries: [
        { connectionId: connection.id, name: "pbc-public-reader-source" },
      ],
    });
    expect(upstream.calls).toHaveLength(upstreamRequests);
    expect(
      (await initialize(group.resource, publicTokens.access_token)).status,
    ).toBe(401);
    const wrongIssuer = await proxy.request(`/mcp/${group.id}`, {
      headers: { Authorization: `Bearer ${privateTokens.access_token}` },
    });
    expect(wrongIssuer.status).toBe(401);
    expect(
      (await publicClient.refresh(privateTokens.refresh_token, resource))
        .status,
    ).toBe(400);
    expect(
      (await privateClient.refresh(publicTokens.refresh_token, group.resource))
        .status,
    ).toBe(400);
    const registrations = await fetch(
      `${app.origin}/api/management/v1/oauth-clients`,
      { headers: app.headers },
    );
    expect(await registrations.json()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ clientId: publicClient.id }),
        expect.objectContaining({ clientId: privateClient.id }),
      ]),
    );
    await server.stop();
    server = installation.serve(flags);
    await server.ready();
    const refreshed = await publicClient.refresh(
      publicTokens.refresh_token,
      resource,
    );
    expect(refreshed.status).toBe(200);
    const nextTokens = await refreshed.json();
    await server.stop();
    const otherFlags = flags.map((value) =>
      value === group.id ? other.id : value,
    );
    server = installation.serve(otherFlags);
    await server.ready();
    expect((await proxy.request(`/mcp/${group.id}`)).status).toBe(404);
    expect(
      (await publicClient.refresh(nextTokens.refresh_token, resource)).status,
    ).toBe(400);
    expect(
      (await initialize(group.resource, privateTokens.access_token)).status,
    ).toBe(200);
    await server.stop();
    server = installation.serve(flags);
    await server.ready();
    expect(
      (await initialize(group.resource, privateTokens.access_token)).status,
    ).toBe(200);
    const inspected = await fetch(
      `${app.origin}/api/management/v1/access-groups/${group.id}`,
      { headers: app.headers },
    );
    const current = await inspected.json();
    const denied = await fetch(
      `${app.origin}/api/management/v1/access-groups/${group.id}/grants/${connection.id}`,
      {
        method: "DELETE",
        headers: app.headers,
        body: JSON.stringify({ revision: current.revision }),
      },
    );
    expect(denied.status).toBe(200);
    const deniedCall = await rpc(nextTokens.access_token, "patchbay.call", {
      connectionId: item.connectionId,
      toolId: item.toolId,
      definitionFingerprint: item.definitionFingerprint,
      arguments: { query: "denied" },
    });
    expect(deniedCall.error).toBeDefined();
    expect(
      upstream.calls.filter((entry) => entry.method === "tools/call"),
    ).toHaveLength(1);
    const authorizations = await app.authorizations(group.id);
    const authorization = authorizations.find(
      (entry) => entry.clientId === publicClient?.id,
    );
    expect(authorization).toBeTruthy();
    const revoked = await fetch(
      `${app.origin}/api/management/v1/access-groups/${group.id}/authorizations/${authorization?.id}`,
      {
        method: "DELETE",
        headers: app.headers,
        body: JSON.stringify({}),
      },
    );
    expect(revoked.status).toBe(200);
    expect(
      (await publicClient.refresh(nextTokens.refresh_token, resource)).status,
    ).toBe(400);
    expect(
      (await initialize(group.resource, privateTokens.access_token)).status,
    ).toBe(200);
    const renewed = await publicClient.enroll(page, resource);
    const resetInspection = await fetch(
      `${app.origin}/api/management/v1/access-groups/${group.id}`,
      { headers: app.headers },
    );
    const beforeReset = await resetInspection.json();
    const reset = await fetch(
      `${app.origin}/api/management/v1/access-groups/${group.id}/access/reset`,
      {
        method: "POST",
        headers: app.headers,
        body: JSON.stringify({
          currentPassword: password,
          revision: beforeReset.revision,
          generation: beforeReset.generation,
        }),
      },
    );
    expect(reset.status).toBe(200);
    expect(
      (await initialize(group.resource, privateTokens.access_token)).status,
    ).toBe(401);
    expect(
      (await publicClient.refresh(renewed.refresh_token, resource)).status,
    ).toBe(400);
    const resetPublic = await proxy.request(`/mcp/${group.id}`, {
      headers: { Authorization: `Bearer ${renewed.access_token}` },
    });
    expect(resetPublic.status).toBe(401);
  } finally {
    await publicClient?.close();
    await privateClient.close();
    await context.close();
    await proxy.close();
    await publicPort.dispose();
    await upstream.close();
  }
});
