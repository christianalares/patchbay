import { createHash, randomBytes } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { createConnection } from "node:net";
import { join } from "node:path";
import {
  auth,
  Client,
  type OAuthClientProvider,
  type OAuthDiscoveryState,
  type StoredOAuthClientInformation,
  type StoredOAuthTokens,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import type { Route } from "@playwright/test";
import { controlledClient } from "./consumer-client.js";
import { consumerInstallation, initialize } from "./consumer-installation.js";
import { readHttpResponse } from "./http.js";
import { expect, test } from "./installation.js";
import {
  browserHeaders,
  identifier,
  issue,
  login,
  password,
} from "./management.js";
import { createTlsProxy } from "./tls-proxy.js";
import { upstreamFixture } from "./upstream.js";

test("Raycast iOS app callback retains browser consent, exact redirects and S256 PKCE", async ({
  installation,
  page,
}) => {
  const fixture = await consumerInstallation(installation);
  const group = await fixture.group("Phone authorization");
  const other = await fixture.group("Other phone resource");
  const redirect = "com.raycast.ios://oauth";
  const registration = await fetch(`${installation.url}/oauth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: "Raycast iOS",
      redirect_uris: [redirect],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      scope: "mcp",
    }),
  });
  expect(registration.status).toBe(201);
  const registered = await registration.json();
  expect(registered.application_type).toBe("native");
  expect(registered.token_endpoint_auth_method).toBe("none");
  expect(registered.client_secret).toBeUndefined();
  expect(await fixture.authorizations(group.id)).toHaveLength(0);

  const callbacks: URL[] = [];
  // Capture the library's redirect at the public resume response. The test
  // models receipt by a native app; Chromium cannot launch the real iOS app.
  await page.route("**/oauth/authorize/*", async (route) => {
    const response = await route.fetch({ maxRedirects: 0 });
    const location = response.headers().location;
    expect(response.status()).toBe(303);
    expect(location).toBeTruthy();
    const target = new URL(location ?? "", installation.url);
    if (target.protocol !== "com.raycast.ios:") {
      await route.fulfill({ response });
      return;
    }
    callbacks.push(target);
    await route.fulfill({
      status: 200,
      contentType: "text/html",
      body: "<!doctype html><h1>Native callback received</h1>",
    });
  });
  for (const wrongVerifier of [true, false]) {
    callbacks.length = 0;
    const verifier = randomBytes(32).toString("base64url");
    const state = randomBytes(32).toString("base64url");
    const params = new URLSearchParams({
      client_id: registered.client_id,
      redirect_uri: redirect,
      response_type: "code",
      resource: group.resource,
      scope: "mcp",
      state,
      nonce: randomBytes(32).toString("base64url"),
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
    });
    const mismatched = new URLSearchParams(params);
    mismatched.set("redirect_uri", `${redirect}/other`);
    const rejected = await fetch(
      `${installation.url}/oauth/authorize?${mismatched}`,
      { redirect: "manual" },
    );
    expect(rejected.status).toBe(400);
    expect(rejected.headers.get("location")).toBeNull();

    await page.goto(`${installation.url}/oauth/authorize?${params}`);
    if (wrongVerifier) {
      await expect(
        page.getByText(`Callback: ${redirect}`, { exact: false }),
      ).toBeVisible();
      await expect(
        page.getByText("does not verify the client's identity", {
          exact: false,
        }),
      ).toBeVisible();
      await page
        .getByLabel("Enrollment Password", { exact: true })
        .fill(group.password);
      await page.getByRole("button", { name: "Continue", exact: true }).click();
    }
    await expect(
      page.getByRole("button", { name: "Authorize client", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Authorize client", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Native callback received" }),
    ).toBeVisible();
    const received = callbacks.at(-1);
    expect(received?.protocol).toBe("com.raycast.ios:");
    expect(received?.host).toBe("oauth");
    expect(received?.pathname).toBe("");
    expect(received?.searchParams.get("state")).toBe(state);
    expect(received?.searchParams.get("iss")).toBe(`${installation.url}/oauth`);
    const code = received?.searchParams.get("code");
    expect(code).toBeTruthy();
    const exchange = await fetch(`${installation.url}/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: registered.client_id,
        redirect_uri: redirect,
        code: code ?? "",
        code_verifier: wrongVerifier
          ? randomBytes(32).toString("base64url")
          : verifier,
      }),
    });
    expect(exchange.status).toBe(wrongVerifier ? 400 : 200);
    if (wrongVerifier) {
      const rejected = await exchange.json();
      expect(rejected.error).toBe("invalid_grant");
    } else {
      const tokens = await exchange.json();
      expect(tokens.id_token).toBeUndefined();
      expect(tokens.scope).toBe("mcp");
      expect(tokens.refresh_token).toBeTruthy();
      const initialization = await initialize(
        group.resource,
        tokens.access_token,
      );
      expect(initialization.status).toBe(200);
      const wrongAudience = await initialize(
        other.resource,
        tokens.access_token,
      );
      expect(wrongAudience.status).toBe(401);

      const refreshBody = new URLSearchParams({
        grant_type: "refresh_token",
        client_id: registered.client_id,
        refresh_token: tokens.refresh_token,
      });
      for (const resource of ["", "https://unknown.example/mcp"]) {
        const invalid = new URLSearchParams(refreshBody);
        invalid.set("resource", resource);
        const rejected = await fetch(`${installation.url}/oauth/token`, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: invalid,
        });
        expect(rejected.status).toBe(400);
      }
      const refreshed = await fetch(`${installation.url}/oauth/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: refreshBody,
      });
      expect(refreshed.status).toBe(200);
      const rotated = await refreshed.json();
      expect(rotated.refresh_token).not.toBe(tokens.refresh_token);
      expect(rotated.scope).toBe("mcp");
      const continued = await initialize(group.resource, rotated.access_token);
      expect(continued.status).toBe(200);
      const otherAudience = await initialize(
        other.resource,
        rotated.access_token,
      );
      expect(otherAudience.status).toBe(401);
      const replay = await fetch(`${installation.url}/oauth/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: refreshBody,
      });
      expect(replay.status).toBe(400);
      const revoked = await initialize(group.resource, rotated.access_token);
      expect(revoked.status).toBe(401);
    }
  }
});

test("Raycast iOS callback exception rejects alternate URIs and confidential or web registrations", async ({
  installation,
}) => {
  const fixture = await consumerInstallation(installation);
  const redirect = "com.raycast.ios://oauth";
  const metadata = {
    application_type: "native",
    redirect_uris: [redirect],
    token_endpoint_auth_method: "none",
  };
  const updates = [
    { application_type: "web" },
    { token_endpoint_auth_method: "client_secret_basic" },
    { token_endpoint_auth_method: "client_secret_post" },
    { redirect_uris: [`${redirect}/other`] },
    { redirect_uris: [`${redirect}?next=https://example.com`] },
    { redirect_uris: [`${redirect}#fragment`] },
    { redirect_uris: ["com.raycast.ios.evil://oauth"] },
    { redirect_uris: ["com.raycast.ios://user@oauth"] },
    { redirect_uris: [redirect, "https://client.example/callback"] },
  ];
  for (const endpoint of [
    "/oauth/register",
    "/api/management/v1/oauth-clients",
  ]) {
    for (const update of updates) {
      const response = await fetch(`${installation.url}${endpoint}`, {
        method: "POST",
        headers: endpoint.startsWith("/api/")
          ? fixture.headers
          : { "Content-Type": "application/json" },
        body: JSON.stringify({ ...metadata, ...update }),
      });
      expect(response.status).toBe(400);
    }
  }
  const ownerRegistration = await fetch(
    `${installation.url}/api/management/v1/oauth-clients`,
    {
      method: "POST",
      headers: fixture.headers,
      body: JSON.stringify(metadata),
    },
  );
  expect(ownerRegistration.status).toBe(201);
});

test("Owner explicitly reveals a reusable group Enrollment Password without ordinary output disclosure", async ({
  installation,
}) => {
  const ownerSetup = await installation.setupOwner(identifier, password);
  expect(ownerSetup.code).toBe(0);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const cookie = await login(installation.url);
  const headers = browserHeaders(installation.url, cookie);
  const created = await fetch(
    `${installation.url}/api/management/v1/access-groups`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({ name: "Consumer team" }),
    },
  );
  expect(created.status).toBe(200);
  const group = await created.json();
  expect(Object.keys(group).sort()).toEqual([
    "generation",
    "grants",
    "id",
    "name",
    "revision",
  ]);
  const path = `${installation.url}/api/management/v1/access-groups/${group.id}/enrollment/reveal`;
  const denied = await fetch(path, {
    method: "POST",
    headers,
    body: JSON.stringify({ currentPassword: "wrong" }),
  });
  expect(denied.status).toBe(401);
  const reveal = await fetch(path, {
    method: "POST",
    headers,
    body: JSON.stringify({ currentPassword: password }),
  });
  expect(reveal.status).toBe(200);
  expect(reveal.headers.get("cache-control")).toBe("no-store");
  const secret = await reveal.json();
  expect(secret.enrollmentPassword).toMatch(/^pb_enroll_[A-Za-z0-9_-]{43}$/);
  await server.stop();
  const restarted = installation.serve(["--origin", installation.url]);
  await restarted.ready();
  const again = await fetch(path, {
    method: "POST",
    headers,
    body: JSON.stringify({ currentPassword: password }),
  });
  const responseBody = await again.json();
  expect(responseBody).toEqual(secret);
  const list = await fetch(
    `${installation.url}/api/management/v1/access-groups`,
    { headers },
  );
  const responseText = await list.text();
  expect(responseText).not.toContain(secret.enrollmentPassword);
});

test("consumer discovery requires HTTPS by default and protects the exact group resource in loopback development", async ({
  installation,
}) => {
  const ownerSetup2 = await installation.setupOwner(identifier, password);
  expect(ownerSetup2.code).toBe(0);
  let server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const cookie = await login(installation.url);
  const created = await fetch(
    `${installation.url}/api/management/v1/access-groups`,
    {
      method: "POST",
      headers: browserHeaders(installation.url, cookie),
      body: JSON.stringify({ name: "Group" }),
    },
  );
  const group = await created.json();
  const resource = `${installation.url}/mcp/${group.id}`;
  const httpResponse = await fetch(resource);
  expect(httpResponse.status).toBe(503);
  for (const path of [
    "/.well-known/oauth-authorization-server",
    "/oauth/.well-known/oauth-authorization-server",
  ]) {
    const disabledMetadata = await fetch(`${installation.url}${path}`, {
      headers: { Accept: "application/json" },
    });
    expect(disabledMetadata.status).toBe(503);
  }
  await server.stop();
  server = installation.serve([
    "--origin",
    installation.url,
    "--dev-consumer-oauth",
  ]);
  await server.ready();
  const response = await fetch(resource);
  expect(response.status).toBe(401);
  expect(response.headers.get("www-authenticate")).toContain(
    `resource_metadata="${installation.url}/.well-known/oauth-protected-resource/mcp/${group.id}"`,
  );
  expect(response.headers.get("www-authenticate")).toContain('scope="mcp"');
  const metadata = await fetch(
    `${installation.url}/.well-known/oauth-protected-resource/mcp/${group.id}`,
  );
  const responseBody2 = await metadata.json();
  expect(responseBody2).toEqual({
    resource,
    authorization_servers: [`${installation.url}/oauth`],
    bearer_methods_supported: ["header"],
    scopes_supported: ["mcp"],
  });
  const issuer = await fetch(
    `${installation.url}/.well-known/oauth-authorization-server/oauth`,
  );
  const config = await issuer.json();
  expect(config.issuer).toBe(`${installation.url}/oauth`);
  expect(config.scopes_supported).toEqual(["mcp", "offline_access"]);
  expect(config.code_challenge_methods_supported).toEqual(["S256"]);
  expect(config.client_id_metadata_document_supported).toBeUndefined();
  const httpResponse2 = await fetch(
    `${installation.url}/oauth/.well-known/openid-configuration`,
  );
  expect(httpResponse2.status).toBe(404);
});

test("OAuth metadata compatibility paths preserve canonical issuer and resource authority", async ({
  installation,
}) => {
  const fixture = await consumerInstallation(installation);
  const group = await fixture.group("Compatibility discovery");
  const headers = { Accept: "application/json" };
  const canonical = await fetch(
    `${installation.url}/.well-known/oauth-authorization-server/oauth`,
    { headers },
  );
  expect(canonical.status).toBe(200);
  const canonicalMetadata = await canonical.json();
  for (const suffix of [
    "/.well-known/oauth-authorization-server",
    "/oauth/.well-known/oauth-authorization-server",
  ]) {
    const path = `${installation.url}${suffix}`;
    const response = await fetch(path, { headers });
    expect(response.status, suffix).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const metadata = await response.json();
    expect(metadata).toMatchObject({
      issuer: `${installation.url}/oauth`,
      authorization_endpoint: `${installation.url}/oauth/authorize`,
      token_endpoint: `${installation.url}/oauth/token`,
      registration_endpoint: `${installation.url}/oauth/register`,
      scopes_supported: ["mcp", "offline_access"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
    });
    expect(metadata).toEqual(canonicalMetadata);
    const head = await fetch(path, { method: "HEAD", headers });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
    const post = await fetch(path, { method: "POST", headers });
    expect(post.status).toBe(405);
    expect(post.headers.get("allow")).toBe("GET, HEAD");
  }
  const protectedResource = await fetch(group.resource);
  expect(protectedResource.status).toBe(401);
  expect(protectedResource.headers.get("www-authenticate")).toContain(
    `resource_metadata="${installation.url}/.well-known/oauth-protected-resource/mcp/${group.id}"`,
  );
});

test("two clients enroll independently with one password and keep exact-resource OAuth credentials across restart", async ({
  installation,
  page,
}) => {
  const ownerSetup3 = await installation.setupOwner(identifier, password);
  expect(ownerSetup3.code).toBe(0);
  let server = installation.serve([
    "--origin",
    installation.url,
    "--dev-consumer-oauth",
  ]);
  await server.ready();
  const loginResult = await login(installation.url);
  const headers = browserHeaders(installation.url, loginResult);
  const created = await fetch(
    `${installation.url}/api/management/v1/access-groups`,
    { method: "POST", headers, body: JSON.stringify({ name: "Work group" }) },
  );
  const group = await created.json();
  const revealed = await fetch(
    `${installation.url}/api/management/v1/access-groups/${group.id}/enrollment/reveal`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({ currentPassword: password }),
    },
  );
  const { enrollmentPassword } = await revealed.json();
  const resource = `${installation.url}/mcp/${group.id}`;
  const first = await controlledClient(installation.url);
  const second = await controlledClient(installation.url, "Second client");
  try {
    const one = await first.enroll(page, resource, enrollmentPassword);
    const two = await second.enroll(page, resource);
    const listed = await fetch(
      `${installation.url}/api/management/v1/access-groups/${group.id}/authorizations`,
      { headers },
    );
    expect(listed.status).toBe(200);
    const authorizations = await listed.json();
    expect(authorizations).toHaveLength(2);
    expect(
      new Set(authorizations.map((item: { id: string }) => item.id)).size,
    ).toBe(2);
    const initialize = (token: string) =>
      fetch(resource, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2025-06-18",
            capabilities: {},
            clientInfo: { name: "Controlled client", version: "1.0" },
          },
        }),
      });
    const initialization = await initialize(one.access_token);
    expect(initialization.status).toBe(200);
    const initialization2 = await initialize(two.access_token);
    expect(initialization2.status).toBe(200);
    const forbiddenManagement = await fetch(
      `${installation.url}/api/management/v1/access-groups`,
      { headers: { Authorization: `Bearer ${one.access_token}` } },
    );
    expect(forbiddenManagement.status).toBe(401);
    await server.stop();
    server = installation.serve([
      "--origin",
      installation.url,
      "--dev-consumer-oauth",
    ]);
    await server.ready();
    const refresh = await first.refresh(one.refresh_token, resource);
    expect(refresh.status).toBe(200);
    const rotated = await refresh.json();
    expect(rotated.refresh_token).not.toBe(one.refresh_token);
    const initialization3 = await initialize(rotated.access_token);
    expect(initialization3.status).toBe(200);
    const refreshResponse = await first.refresh(one.refresh_token, resource);
    expect(refreshResponse.status).toBe(400);
    const initialization4 = await initialize(rotated.access_token);
    expect(initialization4.status).toBe(401);
    const initialization5 = await initialize(two.access_token);
    expect(initialization5.status).toBe(200);
  } finally {
    await first.close();
    await second.close();
  }
});

test("MCP browser origins follow the token's registered client and preflight grants no authority", async ({
  installation,
  page,
}) => {
  const fixture = await consumerInstallation(installation);
  const group = await fixture.group("Browser access");
  const client = await controlledClient(installation.url);
  try {
    const tokens = await client.enroll(page, group.resource, group.password);
    const initialization6 = await initialize(
      group.resource,
      tokens.access_token,
      "https://foreign.example",
    );
    expect(initialization6.status).toBe(403);
    const initialization7 = await initialize(
      group.resource,
      tokens.access_token,
      "null",
    );
    expect(initialization7.status).toBe(403);
    const initialization8 = await initialize(
      group.resource,
      tokens.access_token,
      installation.url,
    );
    expect(initialization8.status).toBe(200);
    const callbackOrigin = new URL(client.redirect).origin;
    const initialization9 = await initialize(
      group.resource,
      tokens.access_token,
      callbackOrigin,
    );
    expect(initialization9.status).toBe(200);
    const preflight = await fetch(group.resource, {
      method: "OPTIONS",
      headers: {
        Origin: callbackOrigin,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers":
          "authorization,content-type,mcp-protocol-version",
      },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe(
      callbackOrigin,
    );
    expect(
      preflight.headers.get("access-control-allow-credentials"),
    ).toBeNull();
    const httpResponse3 = await fetch(group.resource, {
      headers: { Origin: callbackOrigin },
    });
    expect(httpResponse3.status).toBe(401);
  } finally {
    await client.close();
  }
});

test("same client and browser create fresh independent Grants through A, A, B, A and client revocation isolates one", async ({
  installation,
  page,
}) => {
  const fixture = await consumerInstallation(installation);
  const a = await fixture.group("Group A");
  const b = await fixture.group("Group B");
  const client = await controlledClient(installation.url);
  try {
    const first = await client.enroll(page, a.resource, a.password);
    const second = await client.enroll(page, a.resource);
    const third = await client.enroll(page, b.resource, b.password);
    const fourth = await client.enroll(page, a.resource);
    const authorizationList = await fixture.authorizations(a.id);
    expect(authorizationList).toHaveLength(3);
    const authorizationList2 = await fixture.authorizations(b.id);
    expect(authorizationList2).toHaveLength(1);
    const initialization10 = await initialize(b.resource, first.access_token);
    expect(initialization10.status).toBe(401);
    const refreshResponse2 = await client.refresh(
      first.refresh_token,
      b.resource,
    );
    expect(refreshResponse2.status).toBe(400);
    const revoke = await fetch(`${installation.url}/oauth/revoke`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: client.id,
        token: first.access_token,
      }),
    });
    expect(revoke.status).toBe(200);
    const initialization11 = await initialize(a.resource, first.access_token);
    expect(initialization11.status).toBe(401);
    const refreshResponse3 = await client.refresh(
      first.refresh_token,
      a.resource,
    );
    expect(refreshResponse3.status).toBe(400);
    for (const tokens of [second, fourth]) {
      const initialization12 = await initialize(
        a.resource,
        tokens.access_token,
      );
      expect(initialization12.status).toBe(200);
    }
    const initialization13 = await initialize(b.resource, third.access_token);
    expect(initialization13.status).toBe(200);
    const httpResponse4 = await fetch(`${installation.url}/oauth/revoke`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: client.id,
        token: "unknown-token",
      }),
    });
    expect(httpResponse4.status).toBe(200);
  } finally {
    await client.close();
  }
});

test("Owner pre-registration uses the same library profile and never discloses confidential secrets in lists", async ({
  installation,
}) => {
  const fixture = await consumerInstallation(installation);
  const response = await fetch(
    `${installation.url}/api/management/v1/oauth-clients`,
    {
      method: "POST",
      headers: fixture.headers,
      body: JSON.stringify({
        client_name: "Private automation",
        application_type: "web",
        redirect_uris: ["https://client.example/callback"],
        token_endpoint_auth_method: "client_secret_basic",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        scope: "mcp",
      }),
    },
  );
  expect(response.status).toBe(201);
  const registered = await response.json();
  expect(registered.client_secret).toBeTruthy();
  const listing = await fetch(
    `${installation.url}/api/management/v1/oauth-clients`,
    { headers: fixture.headers },
  );
  expect(listing.status).toBe(200);
  const text = await listing.text();
  expect(text).toContain(registered.client_id);
  expect(text).not.toContain(registered.client_secret);
  expect(text).not.toContain("client_secret_expires_at");
  for (const update of [
    { jwks_uri: "http://127.0.0.1/keys" },
    { redirect_uris: ["http://remote.example/callback"] },
    { redirect_uris: ["custom:/callback"] },
    { scope: "openid mcp" },
    { grant_types: ["client_credentials"] },
    { trusted: true },
  ]) {
    const invalid = await fetch(`${installation.url}/oauth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        application_type: "native",
        redirect_uris: ["http://127.0.0.1/callback"],
        token_endpoint_auth_method: "none",
        ...update,
      }),
    });
    expect(invalid.status).toBe(400);
  }
});

test("Owner dashboard reveals only after password proof and clears the secret when dismissed", async ({
  installation,
  page,
}, testInfo) => {
  const fixture = await consumerInstallation(installation);
  const group = await fixture.group("Dashboard clients");
  await page.goto(`${installation.url}/login`);
  await page.getByLabel("Email", { exact: true }).fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("link", { name: "Access Groups", exact: true }).click();
  await page
    .getByRole("link", { name: "Inspect Dashboard clients", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Reveal Enrollment Password", exact: true })
    .click({ timeout: 5000 });
  await page
    .getByLabel("Current Owner password", { exact: true })
    .fill("wrong");
  await page
    .getByRole("button", { name: "Reveal password", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("incorrect");
  await expect(
    page.getByLabel("Current Owner password", { exact: true }),
  ).toHaveValue("wrong");
  await page
    .getByLabel("Current Owner password", { exact: true })
    .fill(password);
  await page
    .getByRole("button", { name: "Reveal password", exact: true })
    .click();
  await expect(page.locator("#revealed-enrollment")).toHaveValue(
    group.password,
  );
  await expect(page.locator("#revealed-enrollment")).toHaveAttribute(
    "type",
    "password",
  );
  await page.screenshot({
    path: testInfo.outputPath("enrollment-desktop.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.locator("#revealed-enrollment")).toBeHidden();
});

test("authenticated online CLI lists authorizations and delivers Enrollment Password only to a new private file", async ({
  installation,
}) => {
  const fixture = await consumerInstallation(installation);
  const group = await fixture.group("CLI enrollment");
  const credential = await issue(installation.url, fixture.cookie);
  const output = join(installation.directory, "enrollment-secret");
  const run = (extra: string[], input?: unknown) =>
    installation
      .launch(
        ["access-group", ...extra, "--url", installation.url, "--json"],
        false,
        input === undefined ? undefined : JSON.stringify(input),
        { PATCHBAY_MANAGEMENT_TOKEN: credential.token },
      )
      .result();
  const reveal = await run(
    ["reveal", "--id", group.id, "--input-stdin", "--output", output],
    { currentPassword: password },
  );
  expect(reveal.code, reveal.stderr).toBe(0);
  expect(reveal.stdout).not.toContain(group.password);
  const fileContents = await readFile(output, "utf8");
  expect(fileContents.trim()).toBe(group.password);
  const fileMetadata = await stat(output);
  expect(fileMetadata.mode & 0o777).toBe(0o600);
  const noCustody = await run(["reveal", "--id", group.id, "--input-stdin"], {
    currentPassword: password,
  });
  expect(noCustody.code).not.toBe(0);
  expect(noCustody.stderr).toContain("SECRET_OUTPUT_REQUIRED");
  const listing = await run(["authorizations", "--id", group.id]);
  expect(listing.code, listing.stderr).toBe(0);
  expect(JSON.parse(listing.stdout)).toEqual([]);
  const existingOutput = await run(
    ["reveal", "--id", group.id, "--input-stdin", "--output", output],
    { currentPassword: password },
  );
  expect(existingOutput.code).not.toBe(0);
  expect(existingOutput.stderr).toContain("OUTPUT_UNAVAILABLE");
  const secretFile = join(installation.directory, "confidential-client");
  const oauth = (flags: string[], input?: unknown) =>
    installation
      .launch(
        ["oauth-client", ...flags, "--url", installation.url, "--json"],
        false,
        input === undefined ? undefined : JSON.stringify(input),
        { PATCHBAY_MANAGEMENT_TOKEN: credential.token },
      )
      .result();
  const registered = await oauth(
    ["register", "--input-stdin", "--output", secretFile],
    {
      client_name: "CLI confidential client",
      application_type: "native",
      redirect_uris: ["http://127.0.0.1/callback"],
      token_endpoint_auth_method: "client_secret_basic",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      scope: "mcp",
    },
  );
  expect(registered.code, registered.stderr).toBe(0);
  const fileContents2 = await readFile(secretFile, "utf8");
  const savedClient = JSON.parse(fileContents2);
  expect(savedClient.client_secret).toBeTruthy();
  const fileMetadata2 = await stat(secretFile);
  expect(fileMetadata2.mode & 0o777).toBe(0o600);
  expect(registered.stdout).not.toContain(savedClient.client_secret);
  const clients = await oauth(["list"]);
  expect(clients.code, clients.stderr).toBe(0);
  expect(clients.stdout).toContain(savedClient.client_id);
  expect(clients.stdout).not.toContain(savedClient.client_secret);
  // Opaque client IDs can start with a hyphen; bind the value to its option.
  const removed = await oauth(["remove", `--id=${savedClient.client_id}`]);
  expect(removed.code, removed.stderr).toBe(0);
  const clientReceipt = await oauth(["list"]);
  expect(clientReceipt.stdout).not.toContain(savedClient.client_id);
});

test("Owner Settings pre-registers a native OAuth client and lists its safe metadata", async ({
  installation,
  page,
}) => {
  await consumerInstallation(installation);
  await page.goto(`${installation.url}/login`);
  await page.getByLabel("Email", { exact: true }).fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page
    .getByText("CLI access and advanced client setup", { exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "OAuth clients", exact: true }),
  ).toBeVisible();
  await page
    .getByLabel("OAuth client name", { exact: true })
    .fill("Dashboard automation");
  await page
    .getByLabel("Redirect URI", { exact: true })
    .fill("http://127.0.0.1/callback");
  await page
    .getByRole("button", { name: "Register OAuth client", exact: true })
    .click();
  await expect(
    page.getByText("Dashboard automation", { exact: true }),
  ).toBeVisible();
});

test("authenticated MCP rejects batches and caps its own body after bearer authentication", async ({
  installation,
  page,
}) => {
  const fixture = await consumerInstallation(installation);
  const group = await fixture.group("MCP limits");
  const client = await controlledClient(installation.url);
  try {
    const tokens = await client.enroll(page, group.resource, group.password);
    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${tokens.access_token}`,
    };
    const batch = await fetch(group.resource, {
      method: "POST",
      headers,
      body: JSON.stringify([{ jsonrpc: "2.0", id: 1, method: "ping" }]),
    });
    expect(batch.status).toBe(400);
    const tooLarge = await fetch(group.resource, {
      method: "POST",
      headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "ping",
        params: { padding: "x".repeat(262144) },
      }),
    });
    expect(tooLarge.status).toBe(413);
    const unauthenticated = await fetch(group.resource, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "[",
    });
    expect(unauthenticated.status).toBe(401);
    for (const method of ["GET", "DELETE"]) {
      const httpResponse5 = await fetch(group.resource, { method, headers });
      expect(httpResponse5.status).toBe(405);
    }
  } finally {
    await client.close();
  }
});

test("codes bind client, redirect, resource and PKCE, expire, and allow only one concurrent exchange", async ({
  installation,
  page,
}) => {
  const fixture = await consumerInstallation(installation);
  const group = await fixture.group("Code bindings");
  const other = await fixture.group("Other resource");
  const client = await controlledClient(installation.url);
  const foreign = await controlledClient(installation.url);
  try {
    let first = true;
    for (const overrides of [
      { client_id: foreign.id },
      { redirect_uri: `${client.redirect}?different=1` },
      { code_verifier: "wrong-verifier-with-at-least-forty-three-characters" },
      { resource: other.resource },
    ]) {
      const approved = await client.authorize(
        page,
        group.resource,
        first ? group.password : undefined,
      );
      first = false;
      const response = await client.exchange(
        approved.code,
        approved.verifier,
        group.resource,
        overrides,
      );
      expect(response.status).toBe(400);
      const responseBody3 = await response.json();
      expect(responseBody3.error).toBe(
        "resource" in overrides ? "invalid_target" : "invalid_grant",
      );
    }
    const approved = await client.authorize(page, group.resource);
    const requests = await Promise.all([
      client.exchange(approved.code, approved.verifier, group.resource),
      client.exchange(approved.code, approved.verifier, group.resource),
    ]);
    expect(requests.map((response) => response.status).sort()).toEqual([
      200, 400,
    ]);
    const replay = await client.exchange(
      approved.code,
      approved.verifier,
      group.resource,
    );
    expect(replay.status).toBe(400);
    const expired = await client.authorize(page, group.resource);
    await installation.advanceClock(61_000);
    const exchangeResponse = await client.exchange(
      expired.code,
      expired.verifier,
      group.resource,
    );
    expect(exchangeResponse.status).toBe(400);
  } finally {
    await client.close();
    await foreign.close();
  }
});

test("concurrent refresh and a lost replacement response fail closed without affecting another authorization", async ({
  installation,
  page,
}) => {
  const fixture = await consumerInstallation(installation);
  const group = await fixture.group("Rotation races");
  const client = await controlledClient(installation.url);
  try {
    const tokens = await client.enroll(page, group.resource, group.password);
    const independent = await client.enroll(page, group.resource);
    const responses = await Promise.all([
      client.refresh(tokens.refresh_token, group.resource),
      client.refresh(tokens.refresh_token, group.resource),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([
      200, 400,
    ]);
    const winner = responses.find((response) => response.status === 200);
    const rotated = await winner?.json();
    const initialization14 = await initialize(
      group.resource,
      rotated.access_token,
    );
    expect(initialization14.status).toBe(401);
    const lost = await client.enroll(page, group.resource);
    const replacement = await client.refresh(
      lost.refresh_token,
      group.resource,
    );
    expect(replacement.status).toBe(200);
    await replacement.body?.cancel();
    const refreshResponse4 = await client.refresh(
      lost.refresh_token,
      group.resource,
    );
    expect(refreshResponse4.status).toBe(400);
    const initialization15 = await initialize(
      group.resource,
      lost.access_token,
    );
    expect(initialization15.status).toBe(401);
    const initialization16 = await initialize(
      group.resource,
      independent.access_token,
    );
    expect(initialization16.status).toBe(200);
  } finally {
    await client.close();
  }
});

test("browser proof enforces nonce, cookie, Origin, explicit consent, cancellation and forgetting", async ({
  installation,
  page,
  browser,
}) => {
  const fixture = await consumerInstallation(installation);
  const group = await fixture.group("Browser proof");
  const client = await controlledClient(installation.url);
  const otherBrowser = await browser.newContext();
  try {
    await page.context().addCookies([
      {
        name: "pb_consumer_proof",
        value: "attacker-chosen-handle",
        url: installation.url,
      },
    ]);
    const start = client.authorization(group.resource);
    await page.goto(start.url);
    const bootText = await page.locator("#consumer-data").textContent();
    const boot = JSON.parse(bootText ?? "{}");
    const pageContent = await page.textContent("body");
    expect(pageContent).not.toContain("Browser proof");
    const browserCookies = await page.context().cookies();
    const cookies = browserCookies
      .map((cookie) => `${cookie.name}=${cookie.value}`)
      .join("; ");
    const endpoint = `${installation.url}/oauth/interaction/${boot.uid}/enroll`;
    for (const origin of [undefined, "null", "https://foreign.example"]) {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Patchbay-Request": "1",
          Cookie: cookies,
          ...(origin === undefined ? {} : { Origin: origin }),
        },
        body: JSON.stringify({ nonce: boot.nonce, password: group.password }),
      });
      expect(response.status).toBe(403);
    }
    for (const body of [
      { nonce: "wrong", password: group.password },
      { nonce: boot.nonce, password: group.password, resource: "replacement" },
    ]) {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: browserHeaders(installation.url, cookies),
        body: JSON.stringify(body),
      });
      expect(response.status).toBe(403);
    }
    const outsider = await otherBrowser.newPage();
    const response = await outsider.goto(page.url());
    expect(response?.status()).toBe(400);
    await expect(
      outsider.getByRole("button", { name: "Authorize client", exact: true }),
    ).toBeHidden();
    await page
      .getByLabel("Enrollment Password", { exact: true })
      .fill(group.password);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Authorize client", exact: true }),
    ).toBeVisible();
    const browserCookies2 = await page.context().cookies();
    expect(
      browserCookies2.find((cookie) => cookie.name === "pb_consumer_proof")
        ?.value,
    ).not.toBe("attacker-chosen-handle");
    await page
      .getByRole("button", { name: "Cancel authorization", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Client callback received" }),
    ).toBeVisible();
    expect(client.callbacks.at(-1)?.searchParams.get("error")).toBe(
      "access_denied",
    );
    const authorizationList3 = await fixture.authorizations(group.id);
    expect(authorizationList3).toHaveLength(0);
    const browserCookies3 = await page
      .context()
      .cookies(`${installation.url}/oauth`);
    const silent = await fetch(
      client.authorization(group.resource, { prompt: "none" }).url,
      {
        redirect: "manual",
        headers: {
          Cookie: browserCookies3
            .map((cookie) => `${cookie.name}=${cookie.value}`)
            .join("; "),
        },
      },
    );
    expect(silent.status).toBe(303);
    expect(
      new URL(silent.headers.get("location") ?? "").searchParams.get("error"),
    ).toMatch(/required$/);
    const tokens = await client.enroll(page, group.resource);
    await page.goto(client.authorization(group.resource).url);
    await page
      .getByRole("button", {
        name: "Forget group in this browser",
        exact: true,
      })
      .click();
    await expect(
      page.getByLabel("Enrollment Password", { exact: true }),
    ).toBeVisible();
    const initialization17 = await initialize(
      group.resource,
      tokens.access_token,
    );
    expect(initialization17.status).toBe(200);
  } finally {
    await client.close();
    await otherBrowser.close();
  }
});

test("Enrollment Password throttles persist across restart and do not trust forwarded peer headers", async ({
  installation,
  page,
}) => {
  const fixture = await consumerInstallation(installation);
  const group = await fixture.group("Throttled group");
  const client = await controlledClient(installation.url);
  try {
    await page.goto(client.authorization(group.resource).url);
    const bootText = await page.locator("#consumer-data").textContent();
    const boot = JSON.parse(bootText ?? "{}");
    const browserCookies4 = await page.context().cookies();
    const headers = browserHeaders(
      installation.url,
      browserCookies4
        .map((cookie) => `${cookie.name}=${cookie.value}`)
        .join("; "),
    );
    const endpoint = `${installation.url}/oauth/interaction/${boot.uid}/enroll`;
    for (let attempt = 0; attempt < 10; attempt++) {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { ...headers, "X-Forwarded-For": `192.0.2.${attempt}` },
        body: JSON.stringify({ nonce: boot.nonce, password: "wrong" }),
      });
      expect(response.status).toBe(401);
      const responseBody4 = await response.json();
      expect(responseBody4.error.code).toBe("INVALID_ENROLLMENT");
    }
    await fixture.server.stop();
    const restarted = fixture.serve();
    await restarted.ready();
    const throttled = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({ nonce: boot.nonce, password: group.password }),
    });
    expect(throttled.status).toBe(429);
    expect(Number(throttled.headers.get("retry-after"))).toBeGreaterThan(0);
    await installation.advanceClock(300_001);
    const allowed = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({ nonce: boot.nonce, password: group.password }),
    });
    expect(allowed.status).toBe(200);
  } finally {
    await client.close();
  }
});

test("group deletion invalidates pending codes, consent and refresh while name reuse creates new identity", async ({
  installation,
  page,
}) => {
  const fixture = await consumerInstallation(installation);
  const group = await fixture.group("Deleted group");
  const client = await controlledClient(installation.url);
  try {
    const active = await client.enroll(page, group.resource, group.password);
    const pending = await client.authorize(page, group.resource);
    await page.goto(client.authorization(group.resource).url);
    await expect(
      page.getByRole("button", { name: "Authorize client", exact: true }),
    ).toBeVisible();
    const deleted = await fetch(
      `${installation.url}/api/management/v1/access-groups/${group.id}`,
      {
        method: "DELETE",
        headers: fixture.headers,
        body: JSON.stringify({ revision: group.revision }),
      },
    );
    expect(deleted.status).toBe(200);
    await page
      .getByRole("button", { name: "Authorize client", exact: true })
      .click();
    await expect(page.getByRole("alert")).toBeVisible();
    const exchangeResponse2 = await client.exchange(
      pending.code,
      pending.verifier,
      group.resource,
    );
    expect(exchangeResponse2.status).toBe(400);
    const refreshResponse5 = await client.refresh(
      active.refresh_token,
      group.resource,
    );
    expect(refreshResponse5.status).toBe(400);
    const initialization18 = await initialize(
      group.resource,
      active.access_token,
    );
    expect(initialization18.status).toBe(404);
    const replacement = await fixture.group("Deleted group");
    expect(replacement.id).not.toBe(group.id);
    const initialization19 = await initialize(
      replacement.resource,
      active.access_token,
    );
    expect(initialization19.status).toBe(401);
  } finally {
    await client.close();
  }
});

test("finite access, browser proof, refresh inactivity and absolute authorization expiry survive the real clock seam", async ({
  installation,
  page,
}) => {
  const fixture = await consumerInstallation(installation);
  const group = await fixture.group("Expiry group");
  const client = await controlledClient(installation.url);
  try {
    const tokens = await client.enroll(page, group.resource, group.password);
    await installation.advanceClock(301_000);
    const initialization20 = await initialize(
      group.resource,
      tokens.access_token,
    );
    expect(initialization20.status).toBe(401);
    const renewed = await client.refresh(tokens.refresh_token, group.resource);
    expect(renewed.status).toBe(200);
    let current = await renewed.json();
    await installation.advanceClock(7 * 86400_000);
    await page.goto(client.authorization(group.resource).url);
    await expect(
      page.getByLabel("Enrollment Password", { exact: true }),
    ).toBeVisible();
    const daySeven = await client.refresh(
      current.refresh_token,
      group.resource,
    );
    expect(daySeven.status).toBe(200);
    const inactive = await daySeven.json();
    await installation.advanceClock(30 * 86400_000 + 1000);
    const refreshResponse6 = await client.refresh(
      inactive.refresh_token,
      group.resource,
    );
    expect(refreshResponse6.status).toBe(400);
    const absolute = await client.enroll(page, group.resource, group.password);
    current = absolute;
    for (let interval = 0; interval < 12; interval++) {
      await installation.advanceClock(29 * 86400_000);
      const response = await client.refresh(
        current.refresh_token,
        group.resource,
      );
      expect(response.status).toBe(200);
      const responseBody5 = await response.json();
      current = responseBody5;
    }
    await installation.advanceClock(18 * 86400_000);
    const refreshResponse7 = await client.refresh(
      current.refresh_token,
      group.resource,
    );
    expect(refreshResponse7.status).toBe(400);
    const initialization21 = await initialize(
      group.resource,
      current.access_token,
    );
    expect(initialization21.status).toBe(401);
    const refreshResponse8 = await client.refresh(
      tokens.refresh_token,
      group.resource,
    );
    expect(refreshResponse8.status).toBe(400);
    await installation.advanceClock(30 * 86400_000 + 1000);
    const removed = await fetch(client.authorization(group.resource).url, {
      redirect: "manual",
    });
    expect(removed.status).toBe(400);
  } finally {
    await client.close();
  }
});

test("Codex offline scope survives authorization without a prompt and explicit refresh", async ({
  installation,
  page,
}) => {
  const fixture = await consumerInstallation(installation);
  const group = await fixture.group("Codex offline access");
  const client = await controlledClient(
    installation.url,
    "Codex",
    "none",
    true,
    "mcp offline_access",
  );
  try {
    const authorization = client.authorization(group.resource, {
      scope: "mcp offline_access",
    });
    await page.goto(authorization.url);
    await page
      .getByLabel("Enrollment Password", { exact: true })
      .fill(group.password);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Authorize client", exact: true }),
    ).toBeVisible();
    expect(await fixture.authorizations(group.id)).toHaveLength(0);
    await page
      .getByRole("button", { name: "Authorize client", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Client callback received" }),
    ).toBeVisible();
    const callback = client.callbacks.at(-1);
    expect(callback?.searchParams.get("state")).toBe(authorization.state);
    expect(callback?.searchParams.get("iss")).toBe(`${installation.url}/oauth`);
    const response = await client.exchange(
      callback?.searchParams.get("code") ?? "",
      authorization.verifier,
      group.resource,
    );
    expect(response.status).toBe(200);
    const tokens = await response.json();
    expect(tokens.scope).toBe("mcp");
    expect(tokens.refresh_token).toBeTruthy();
    expect(tokens.id_token).toBeUndefined();

    await installation.advanceClock(301_000);
    const expired = await initialize(group.resource, tokens.access_token);
    expect(expired.status).toBe(401);
    // Refreshing with both scopes proves the continuing grant retained the
    // requested offline scope; the MCP access token must still carry only mcp.
    const refreshed = await client.refresh(
      tokens.refresh_token,
      group.resource,
      {
        scope: "mcp offline_access",
      },
    );
    expect(refreshed.status).toBe(200);
    const renewed = await refreshed.json();
    expect(renewed.scope).toBe("mcp");
    expect(renewed.refresh_token).toBeTruthy();
    expect(renewed.refresh_token).not.toBe(tokens.refresh_token);
    const initialized = await initialize(group.resource, renewed.access_token);
    expect(initialized.status).toBe(200);

    const cookies = await page.context().cookies(`${installation.url}/oauth`);
    const silent = await fetch(
      client.authorization(group.resource, {
        scope: "mcp offline_access",
        prompt: "none",
      }).url,
      {
        redirect: "manual",
        headers: {
          Cookie: cookies
            .map((cookie) => `${cookie.name}=${cookie.value}`)
            .join("; "),
        },
      },
    );
    expect(silent.status).toBe(303);
    const rejected = new URL(silent.headers.get("location") ?? "");
    expect(rejected.searchParams.get("error")).toMatch(/required$/);
    expect(rejected.searchParams.has("code")).toBe(false);
    expect(await fixture.authorizations(group.id)).toHaveLength(1);
  } finally {
    await client.close();
  }
});

test("official pinned OAuth client uses discovery, public DCR, offline consent, refresh and modern MCP", async ({
  installation,
  page,
}) => {
  const fixture = await consumerInstallation(installation);
  const group = await fixture.group("Official SDK");
  const callback = await controlledClient(installation.url);
  let information: StoredOAuthClientInformation | undefined;
  let tokens: StoredOAuthTokens | undefined;
  let verifier = "";
  let authorization: URL | undefined;
  let discovery: OAuthDiscoveryState | undefined;
  const state = "controlled-sdk-state-with-entropy-9a38bcbfc";
  const provider: OAuthClientProvider = {
    redirectUrl: callback.redirect,
    clientMetadata: {
      application_type: "native",
      redirect_uris: [callback.redirect],
      client_name: "Pinned official SDK",
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      scope: "mcp",
    },
    state: () => state,
    clientInformation: () => information,
    saveClientInformation: (value) => {
      information = value;
    },
    tokens: () => tokens,
    saveTokens: (value) => {
      tokens = value;
    },
    saveCodeVerifier: (value) => {
      verifier = value;
    },
    codeVerifier: () => verifier,
    redirectToAuthorization: (value) => {
      authorization = value;
    },
    discoveryState: () => discovery,
    saveDiscoveryState: (value) => {
      discovery = value;
    },
  };
  try {
    const authorizationResult = await auth(provider, {
      serverUrl: group.resource,
    });
    expect(authorizationResult).toBe("REDIRECT");
    if (!authorization) {
      throw new Error("SDK did not create authorization URL");
    }
    expect(authorization.searchParams.get("scope")?.split(" ")).toEqual(
      expect.arrayContaining(["mcp", "offline_access"]),
    );
    expect(authorization.searchParams.get("prompt")).toBe("consent");
    await page.goto(authorization.href);
    await page
      .getByLabel("Enrollment Password", { exact: true })
      .fill(group.password);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page
      .getByRole("button", { name: "Authorize client", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Client callback received" }),
    ).toBeVisible();
    const result = callback.callbacks.at(-1);
    expect(result?.searchParams.get("state")).toBe(state);
    const authorizationResult2 = await auth(provider, {
      serverUrl: group.resource,
      authorizationCode: result?.searchParams.get("code") ?? "",
      iss: result?.searchParams.get("iss") ?? "",
    });
    expect(authorizationResult2).toBe("AUTHORIZED");
    const saved = await provider.tokens();
    expect(saved?.refresh_token).toBeTruthy();
    const mcp = new Client(
      { name: "Pinned SDK", version: "1.0" },
      {
        capabilities: {},
        versionNegotiation: {
          mode: { pin: "2026-07-28" },
          probe: { maxRetries: 0 },
        },
        supportedProtocolVersions: ["2026-07-28"],
      },
    );
    const transport = new StreamableHTTPClientTransport(
      new URL(group.resource),
      {
        requestInit: {
          headers: { Authorization: `Bearer ${saved?.access_token}` },
        },
        reconnectionOptions: {
          maxRetries: 0,
          initialReconnectionDelay: 100,
          maxReconnectionDelay: 100,
          reconnectionDelayGrowFactor: 1,
        },
      },
    );
    try {
      await mcp.connect(transport);
      expect(mcp.getServerVersion()?.name).toBe("Patchbay");
    } finally {
      await mcp.close();
    }
    await fixture.server.stop();
    const restarted = fixture.serve();
    await restarted.ready();
    const authorizationResult3 = await auth(provider, {
      serverUrl: group.resource,
    });
    expect(authorizationResult3).toBe("AUTHORIZED");
    const savedTokens = await provider.tokens();
    expect(savedTokens?.refresh_token).not.toBe(saved?.refresh_token);
  } finally {
    await callback.close();
  }
});

test("confidential Basic and POST clients require their library-issued secret for code and refresh", async ({
  installation,
  page,
}) => {
  const fixture = await consumerInstallation(installation);
  const group = await fixture.group("Confidential clients");
  for (const method of ["client_secret_basic", "client_secret_post"] as const) {
    const client = await controlledClient(installation.url, method, method);
    try {
      expect(client.secret).toBeTruthy();
      const code = await client.authorize(
        page,
        group.resource,
        method === "client_secret_basic" ? group.password : undefined,
      );
      const denied = await fetch(`${installation.url}/oauth/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          client_id: client.id,
          client_secret: "wrong-secret",
          code: code.code,
          code_verifier: code.verifier,
          redirect_uri: client.redirect,
          resource: group.resource,
        }),
      });
      expect(denied.status).toBe(401);
      const response = await client.exchange(
        code.code,
        code.verifier,
        group.resource,
      );
      expect(response.status).toBe(200);
      const tokens = await response.json();
      const initialization22 = await initialize(
        group.resource,
        tokens.access_token,
      );
      expect(initialization22.status).toBe(200);
      const refreshResponse9 = await client.refresh(
        tokens.refresh_token,
        group.resource,
      );
      expect(refreshResponse9.status).toBe(200);
    } finally {
      await client.close();
    }
  }
});

test("trusted HTTPS proxy preserves canonical issuer and Secure consumer cookies under forwarding spoofing", async ({
  installation,
}) => {
  const ownerSetup4 = await installation.setupOwner(identifier, password);
  expect(ownerSetup4.code).toBe(0);
  const proxy = await createTlsProxy(installation.directory, installation.url);
  const server = installation.serve(["--origin", proxy.origin]);
  await server.ready();
  try {
    const loginResponse = await proxy.request("/api/auth/sign-in/email", {
      method: "POST",
      headers: browserHeaders(proxy.origin),
      body: JSON.stringify({ email: identifier, password }),
    });
    expect(loginResponse.status).toBe(200);
    const cookie = loginResponse.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    const created = await proxy.request("/api/management/v1/access-groups", {
      method: "POST",
      headers: browserHeaders(proxy.origin, cookie),
      body: JSON.stringify({ name: "Secure group" }),
    });
    const group = await created.json();
    const resource = `${proxy.origin}/mcp/${group.id}`;
    for (const path of [
      "/.well-known/oauth-authorization-server/oauth",
      "/.well-known/oauth-authorization-server",
      "/oauth/.well-known/oauth-authorization-server",
    ]) {
      const metadata = await proxy.request(path, {
        headers: {
          "X-Forwarded-Proto": "http",
          "X-Forwarded-Host": "attacker.example",
        },
      });
      expect(metadata.status).toBe(200);
      const document = await metadata.json();
      expect(document.issuer).toBe(`${proxy.origin}/oauth`);
    }
    const registered = await proxy.request("/oauth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        application_type: "native",
        redirect_uris: ["http://127.0.0.1/callback"],
        token_endpoint_auth_method: "none",
        response_types: ["code"],
        grant_types: ["authorization_code", "refresh_token"],
      }),
    });
    expect(registered.status).toBe(201);
    const client = await registered.json();
    const verifier = "long-enough-control-verifier-value-12345678901234567890";
    const { createHash } = await import("node:crypto");
    const params = new URLSearchParams({
      client_id: client.client_id,
      redirect_uri: "http://127.0.0.1/callback",
      resource,
      scope: "mcp",
      response_type: "code",
      code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    });
    params.set("nonce", "unused-oidc-nonce");
    params.set("state", "unchanged-oauth-state");
    const authorization = await proxy.request(`/oauth/authorize?${params}`, {
      headers: { "X-Forwarded-Proto": "http", "X-Forwarded-For": "192.0.2.1" },
    });
    expect(authorization.status).toBe(303);
    expect(
      authorization.headers
        .getSetCookie()
        .every((value) => /; secure/i.test(value)),
    ).toBe(true);
    expect(
      new URL(authorization.headers.get("location") ?? "", proxy.origin).origin,
    ).toBe(proxy.origin);
    expect(
      new URL(authorization.headers.get("location") ?? "", proxy.origin)
        .pathname,
    ).toMatch(/^\/oauth\/interaction\/[^/]+$/);
    const wrongHost = await proxy.request("/oauth/authorize", {
      headers: {
        Host: "attacker.example",
        "X-Forwarded-Host": new URL(proxy.origin).host,
      },
    });
    expect(wrongHost.status).toBe(403);
  } finally {
    await server.stop();
    await proxy.close();
  }
  const forbidden = await installation
    .serve([
      "--origin",
      installation.url,
      "--host",
      "0.0.0.0",
      "--dev-consumer-oauth",
    ])
    .result();
  expect(forbidden.code).not.toBe(0);
  expect(forbidden.stderr).toContain("CONFIG_INVALID");
});

test("Owner recovery preserves enrollment, remembered group proof, consumer credentials and Connection credentials", async ({
  installation,
  page,
}) => {
  const fixture = await consumerInstallation(installation);
  const group = await fixture.group("Recovery continuity");
  const client = await controlledClient(installation.url);
  const upstream = await upstreamFixture();
  try {
    const credential = await issue(installation.url, fixture.cookie);
    const connection = await fetch(
      `${installation.url}/api/management/v1/connections`,
      {
        method: "POST",
        headers: fixture.headers,
        body: JSON.stringify({
          name: "Recovery connection",
          providerName: "Controlled",
          endpoint: upstream.endpoint,
          network: "internal",
          allowPlaintextCredentials: true,
          protocolVersion: "2026-07-28",
          credential: {
            type: "bearer",
            secret: "connection-credential-preserved-canary",
          },
        }),
      },
    );
    expect(connection.status).toBe(200);
    const saved = await connection.json();
    const tokens = await client.enroll(page, group.resource, group.password);
    await fixture.server.stop();
    const recoveredPassword = "new-owner-recovery-password-canary";
    const recovered = await installation
      .launch(
        [
          "owner",
          "recover",
          "--data-dir",
          installation.dataDir,
          "--yes",
          "--password-stdin",
          "--json",
        ],
        false,
        recoveredPassword,
      )
      .result();
    expect(recovered.code, recovered.stderr).toBe(0);
    const restarted = fixture.serve();
    await restarted.ready();
    const httpResponse6 = await fetch(
      `${installation.url}/api/management/v1/access-groups`,
      {
        headers: fixture.headers,
      },
    );
    expect(httpResponse6.status).toBe(401);
    const httpResponse7 = await fetch(
      `${installation.url}/api/management/v1/access-groups`,
      {
        headers: { Authorization: `Bearer ${credential.token}` },
      },
    );
    expect(httpResponse7.status).toBe(401);
    const initialization23 = await initialize(
      group.resource,
      tokens.access_token,
    );
    expect(initialization23.status).toBe(200);
    const refreshResponse10 = await client.refresh(
      tokens.refresh_token,
      group.resource,
    );
    expect(refreshResponse10.status).toBe(200);
    const remembered = await client.enroll(page, group.resource);
    const initialization24 = await initialize(
      group.resource,
      remembered.access_token,
    );
    expect(initialization24.status).toBe(200);
    const signedIn = await fetch(`${installation.url}/api/auth/sign-in/email`, {
      method: "POST",
      headers: browserHeaders(installation.url),
      body: JSON.stringify({ email: identifier, password: recoveredPassword }),
    });
    expect(signedIn.status).toBe(200);
    const currentHeaders = browserHeaders(
      installation.url,
      signedIn.headers
        .getSetCookie()
        .map((value) => value.split(";")[0])
        .join("; "),
    );
    const reveal = await fetch(
      `${installation.url}/api/management/v1/access-groups/${group.id}/enrollment/reveal`,
      {
        method: "POST",
        headers: currentHeaders,
        body: JSON.stringify({ currentPassword: recoveredPassword }),
      },
    );
    const responseBody7 = await reveal.json();
    expect(responseBody7.enrollmentPassword).toBe(group.password);
    const probe = await fetch(
      `${installation.url}/api/management/v1/connections/${saved.id}/probe`,
      { method: "POST", headers: currentHeaders, body: "{}" },
    );
    expect(probe.status).toBe(200);
    expect(upstream.calls.length).toBeGreaterThan(0);
    expect(
      upstream.calls.every(
        (call) =>
          call.authorization ===
            "Bearer connection-credential-preserved-canary" &&
          call.cookie === undefined,
      ),
    ).toBe(true);
    await restarted.stop();
    const output = await restarted.result();
    for (const secret of [
      group.password,
      tokens.access_token,
      tokens.refresh_token,
      credential.token,
      "connection-credential-preserved-canary",
    ]) {
      expect(output.stdout + output.stderr).not.toContain(secret);
    }
  } finally {
    await client.close();
    await upstream.close();
  }
});

test("bounded chunked protocol bodies cannot hold the mutation queue and timed-out readers are closed", async ({
  installation,
  page,
}) => {
  const fixture = await consumerInstallation(installation);
  const group = await fixture.group("Bounded protocol bodies");
  const client = await controlledClient(installation.url);
  try {
    const tokens = await client.enroll(page, group.resource, group.password);
    let slow: ReturnType<typeof httpRequest> | undefined;
    const slowResponse = new Promise<Response>((resolve, reject) => {
      slow = httpRequest(
        `${installation.url}/oauth/token`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            "Transfer-Encoding": "chunked",
          },
        },
        (incoming) => {
          readHttpResponse(incoming).then(resolve, reject);
        },
      );
      slow.on("error", reject);
      slow.write("grant_type=refresh_token&");
    });
    const start = Date.now();
    const refreshed = await client.refresh(
      tokens.refresh_token,
      group.resource,
    );
    expect(refreshed.status).toBe(200);
    expect(Date.now() - start).toBeLessThan(2000);
    const timeout = await slowResponse;
    expect(timeout.status).toBe(408);
    expect(timeout.headers.get("connection")).toBe("close");
    slow?.destroy();
    const current = await refreshed.json();
    for (const body of [
      new URLSearchParams({
        grant_type: "refresh_token",
        client_id: client.id,
        refresh_token: current.refresh_token,
        resource: group.resource,
      }).toString() + `&resource=${encodeURIComponent(group.resource)}`,
      "grant_type=refresh_token&grant_type=authorization_code",
    ]) {
      const response = await fetch(`${installation.url}/oauth/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
      });
      expect(response.status).toBe(400);
    }
    for (const body of ["[", "[]", '{"redirect_uris":17}']) {
      const response = await fetch(`${installation.url}/oauth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      });
      expect(response.status).toBe(400);
    }
    const refreshResponse11 = await client.refresh(
      current.refresh_token,
      group.resource,
    );
    expect(refreshResponse11.status).toBe(200);
  } finally {
    await client.close();
  }
});

test("changing advertised issuer does not rebase old client registration, proof or tokens", async ({
  installation,
  page,
}) => {
  const fixture = await consumerInstallation(installation);
  const group = await fixture.group("Origin continuity boundary");
  const client = await controlledClient(installation.url);
  try {
    const tokens = await client.enroll(page, group.resource, group.password);
    await fixture.server.stop();
    const origin = `http://localhost:${installation.port}`;
    const restarted = installation.serve([
      "--origin",
      origin,
      "--dev-consumer-oauth",
    ]);
    await restarted.ready();
    const resource = `${origin}/mcp/${group.id}`;
    const authorization = new URL(client.authorization(resource).url);
    const response = await new Promise<Response>((resolve, reject) => {
      const request = httpRequest(
        authorization,
        { headers: { Host: new URL(origin).host } },
        (incoming) => {
          readHttpResponse(incoming).then(resolve, reject);
        },
      );
      request.on("error", reject);
      request.end();
    });
    expect(response.status).toBe(400);
    const denied = await new Promise<Response>((resolve, reject) => {
      const request = httpRequest(
        `${installation.url}/mcp/${group.id}`,
        {
          headers: {
            Host: new URL(origin).host,
            Authorization: `Bearer ${tokens.access_token}`,
          },
        },
        (incoming) => {
          readHttpResponse(incoming).then(resolve, reject);
        },
      );
      request.on("error", reject);
      request.end();
    });
    expect(denied.status).toBe(401);
  } finally {
    await client.close();
  }
});

test("consumer issuance queue rejects excess pipelined admission safely and remains usable", async ({
  installation,
}) => {
  const fixture = await consumerInstallation(installation);
  const group = await fixture.group("Queue admission");
  const client = await controlledClient(installation.url);
  try {
    const target = new URL(client.authorization(group.resource).url);
    const raw = await new Promise<string>((resolve, reject) => {
      const socket = createConnection(installation.port, "127.0.0.1");
      const chunks: Buffer[] = [];
      socket.setTimeout(10_000, () => {
        socket.destroy();
        reject(new Error("Pipelined responses timed out"));
      });
      socket.on("data", (chunk: Buffer) => chunks.push(chunk));
      socket.on("error", reject);
      socket.on("end", () => resolve(Buffer.concat(chunks).toString()));
      socket.on("connect", () => {
        socket.write(
          Array.from(
            { length: 96 },
            (_, index) =>
              `GET ${target.pathname}${target.search} HTTP/1.1\r\nHost: ${target.host}\r\nConnection: ${index === 95 ? "close" : "keep-alive"}\r\n\r\n`,
          ).join(""),
        );
      });
    });
    const statuses = [...raw.matchAll(/HTTP\/1\.1 (\d{3})/g)].map((match) =>
      Number(match[1]),
    );
    expect(statuses).toHaveLength(96);
    expect(statuses).toContain(503);
    expect(statuses.every((status) => status === 303 || status === 503)).toBe(
      true,
    );
    expect(raw).toContain("temporarily_unavailable");
    const httpResponse8 = await fetch(
      `${installation.url}/.well-known/oauth-protected-resource/mcp/${group.id}`,
    );
    expect(httpResponse8.status).toBe(200);
  } finally {
    await client.close();
  }
});

test("DCR peer budget survives restart, unreferenced capacity is bounded, and 30-day cleanup retains a usable client", async ({
  installation,
  page,
}) => {
  test.setTimeout(120_000);
  const fixture = await consumerInstallation(installation);
  const group = await fixture.group("Registration retention");
  const client = await controlledClient(installation.url);
  const metadata = {
    application_type: "native",
    redirect_uris: [client.redirect],
    token_endpoint_auth_method: "none",
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    scope: "mcp",
  };
  const register = (index: number) =>
    fetch(`${installation.url}/oauth/register`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": `192.0.2.${index % 250}`,
      },
      body: JSON.stringify({
        ...metadata,
        client_name: `Unreferenced client ${index}`,
      }),
    });
  try {
    const tokens = await client.enroll(page, group.resource, group.password);
    let lastId = "";
    for (let index = 0; index < 19; index++) {
      const response = await register(index);
      expect(response.status).toBe(201);
      const responseBody8 = await response.json();
      lastId = responseBody8.client_id;
    }
    const registrationResponse = await register(19);
    expect(registrationResponse.status).toBe(429);
    await fixture.server.stop();
    const restarted = fixture.serve();
    await restarted.ready();
    const stillThrottled = await register(19);
    expect(stillThrottled.status).toBe(429);
    expect(Number(stillThrottled.headers.get("retry-after"))).toBeGreaterThan(
      0,
    );
    let inWindow = 20;
    for (let index = 19; index < 1000; index++) {
      if (inWindow === 20) {
        await installation.advanceClock(3600_001);
        inWindow = 0;
      }
      const response = await register(index);
      expect(response.status).toBe(201);
      const responseBody9 = await response.json();
      lastId = responseBody9.client_id;
      inWindow++;
    }
    if (inWindow === 20) {
      await installation.advanceClock(3600_001);
    }
    const full = await register(1000);
    expect(full.status).toBe(503);
    const responseText2 = await full.text();
    expect(responseText2).toContain("capacity");
    let response = await client.refresh(tokens.refresh_token, group.resource);
    expect(response.status).toBe(200);
    let current = await response.json();
    await installation.advanceClock(29 * 86400_000);
    const refreshResponse12 = await client.refresh(
      current.refresh_token,
      group.resource,
    );
    response = refreshResponse12;
    expect(response.status).toBe(200);
    const responseBody10 = await response.json();
    current = responseBody10;
    await installation.advanceClock(2 * 86400_000);
    const expiredClient = await fetch(
      client.authorization(group.resource, { client_id: lastId }).url,
      { redirect: "manual" },
    );
    expect(expiredClient.status).toBe(400);
    const registrationResponse2 = await register(1001);
    expect(registrationResponse2.status).toBe(201);
    const refreshResponse13 = await client.refresh(
      current.refresh_token,
      group.resource,
    );
    expect(refreshResponse13.status).toBe(200);
  } finally {
    await client.close();
  }
});

test("consent previews current Connection modes and continuing delegation at desktop and mobile sizes", async ({
  installation,
  page,
}, testInfo) => {
  const fixture = await consumerInstallation(installation);
  const group = await fixture.group("Team tools");
  const upstream = await upstreamFixture();
  const client = await controlledClient(
    installation.url,
    "Controlled desktop client",
  );
  try {
    const created = await fetch(
      `${installation.url}/api/management/v1/connections`,
      {
        method: "POST",
        headers: fixture.headers,
        body: JSON.stringify({
          name: "Shared Work",
          providerName: "Controlled",
          endpoint: upstream.endpoint,
          network: "internal",
          allowPlaintextCredentials: false,
          protocolVersion: "2026-07-28",
          credential: { type: "none" },
        }),
      },
    );
    expect(created.status).toBe(200);
    const connection = await created.json();
    const granted = await fetch(
      `${installation.url}/api/management/v1/access-groups/${group.id}/grants/${connection.id}`,
      {
        method: "PUT",
        headers: fixture.headers,
        body: JSON.stringify({ revision: group.revision, mode: "all" }),
      },
    );
    expect(granted.status).toBe(200);
    await page.goto(client.authorization(group.resource).url);
    await page
      .getByLabel("Enrollment Password", { exact: true })
      .fill(group.password);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(
      page.getByRole("region", { name: "Current permissions" }),
    ).toContainText("Shared Work · All tools, including future tools");
    await expect(
      page.getByText(
        "This client can use this Access Group's current permissions.",
        { exact: false },
      ),
    ).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath("consent-desktop.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: testInfo.outputPath("consent-mobile.png"),
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Cancel authorization", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Client callback received" }),
    ).toBeVisible();
    const authorizationList4 = await fixture.authorizations(group.id);
    expect(authorizationList4).toHaveLength(0);
    expect(upstream.calls).toHaveLength(0);
  } finally {
    await client.close();
    await upstream.close();
  }
});

test("OAuth-only profile rejects identity, remote metadata, invalid modes and POST authorization without outbound resolution", async ({
  installation,
}) => {
  const fixture = await consumerInstallation(installation);
  const group = await fixture.group("Bounded OAuth profile");
  const client = await controlledClient(installation.url);
  try {
    for (const overrides of [
      { scope: "openid mcp" },
      { response_type: "id_token" },
      { response_mode: "form_post" },
      { request_uri: client.redirect },
      { client_id: client.redirect },
      { code_challenge_method: "plain" },
      {
        nonce: "unused-oidc-nonce",
        claims: JSON.stringify({ id_token: { sub: null } }),
      },
    ]) {
      const response = await fetch(
        client.authorization(group.resource, overrides).url,
        { redirect: "manual" },
      );
      expect(response.status, JSON.stringify(overrides)).toBe(400);
    }
    const post = await fetch(`${installation.url}/oauth/authorize`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URL(client.authorization(group.resource).url).searchParams,
    });
    expect(post.status).toBe(405);
    for (const path of [
      "/oauth/.well-known/openid-configuration",
      "/.well-known/openid-configuration/oauth",
      "/oauth/me",
      "/oauth/session/end",
    ]) {
      const httpResponse9 = await fetch(`${installation.url}${path}`, {
        redirect: "manual",
      });
      expect(httpResponse9.status).toBe(404);
    }
    const preflight = await fetch(`${installation.url}/oauth/token`, {
      method: "OPTIONS",
      headers: {
        Origin: new URL(client.redirect).origin,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type,authorization",
      },
    });
    expect(preflight.status).toBe(204);
    expect(
      preflight.headers.get("access-control-allow-credentials"),
    ).toBeNull();
    const forbidden = await fetch(`${installation.url}/oauth/token`, {
      method: "OPTIONS",
      headers: { Origin: "null", "Access-Control-Request-Method": "POST" },
    });
    expect(forbidden.status).toBe(403);
    expect(client.callbacks).toHaveLength(0);
  } finally {
    await client.close();
  }
});

test("access-only consent issues no refresh token and internal group-switch forms enforce Origin and library XSRF", async ({
  installation,
  page,
}) => {
  const fixture = await consumerInstallation(installation);
  const a = await fixture.group("Access only");
  const b = await fixture.group("Switch target");
  const client = await controlledClient(
    installation.url,
    "Access-only client",
    "none",
    false,
  );
  try {
    const approved = await client.authorize(page, a.resource, a.password);
    const response = await client.exchange(
      approved.code,
      approved.verifier,
      a.resource,
    );
    expect(response.status).toBe(200);
    const tokens = await response.json();
    expect(tokens.refresh_token).toBeUndefined();
    let capture: (route: Route) => void = () => {};
    const confirmation = new Promise<Route>((resolve) => {
      capture = resolve;
    });
    await page.route("**/oauth/session/end/confirm", (route) => {
      capture(route);
    });
    await page.goto(client.authorization(b.resource).url);
    await page
      .getByLabel("Enrollment Password", { exact: true })
      .fill(b.password);
    const continuation = page
      .getByRole("button", { name: "Continue", exact: true })
      .click();
    const nativeForm = await confirmation;
    const nativeHeaders = await nativeForm.request().allHeaders();
    expect(nativeHeaders.origin).toBe(installation.url);
    const xsrf = new URLSearchParams(nativeForm.request().postData() ?? "").get(
      "xsrf",
    );
    expect(xsrf).toBeTruthy();
    const browserCookies5 = await page
      .context()
      .cookies(`${installation.url}/oauth`);
    const cookie = browserCookies5
      .map((item) => `${item.name}=${item.value}`)
      .join("; ");
    const path = `${installation.url}/oauth/session/end/confirm`;
    const httpResponse10 = await fetch(path, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Cookie: cookie,
      },
      body: new URLSearchParams({ xsrf: xsrf ?? "", logout: "yes" }),
    });
    expect(httpResponse10.status).toBe(403);
    const httpResponse11 = await fetch(path, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: installation.url,
        Cookie: cookie,
      },
      body: new URLSearchParams({ xsrf: "wrong", logout: "yes" }),
    });
    expect(httpResponse11.status).toBe(400);
    await nativeForm.continue();
    await continuation;
    await expect(
      page.getByRole("button", { name: "Authorize client", exact: true }),
    ).toBeVisible();
    const initialization25 = await initialize(a.resource, tokens.access_token);
    expect(initialization25.status).toBe(200);
  } finally {
    await client.close();
  }
});

test("hard process loss during rotation and failed storage startup never resurrect consumed authority", async ({
  installation,
  page,
}) => {
  test.setTimeout(60_000);
  const fixture = await consumerInstallation(installation);
  const group = await fixture.group("Crash continuity");
  const client = await controlledClient(installation.url);
  let server = fixture.server;
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const tokens = await client.enroll(
        page,
        group.resource,
        attempt === 0 ? group.password : undefined,
      );
      const inFlight = client
        .refresh(tokens.refresh_token, group.resource)
        .then(async (response) => (response.ok ? response.json() : undefined))
        .catch(() => undefined);
      await server.stop("SIGKILL");
      const replacement = await inFlight;
      server = fixture.serve();
      await server.ready();
      const prior = await client.refresh(tokens.refresh_token, group.resource);
      expect([200, 400]).toContain(prior.status);
      if (replacement) {
        expect(prior.status).toBe(400);
        const initialization26 = await initialize(
          group.resource,
          replacement.access_token,
        );
        expect(initialization26.status).toBe(401);
      }
      if (prior.status === 200) {
        const winner = await prior.json();
        const initialization27 = await initialize(
          group.resource,
          winner.access_token,
        );
        expect(initialization27.status).toBe(200);
        const refreshResponse14 = await client.refresh(
          tokens.refresh_token,
          group.resource,
        );
        expect(refreshResponse14.status).toBe(400);
        const initialization28 = await initialize(
          group.resource,
          winner.access_token,
        );
        expect(initialization28.status).toBe(401);
      }
    }
    const durable = await client.enroll(page, group.resource);
    await server.stop();
    const fault = await installation
      .serve(["--origin", installation.url, "--dev-consumer-oauth"], true)
      .result();
    expect(fault.code).not.toBe(0);
    server = fixture.serve();
    await server.ready();
    const refreshResponse15 = await client.refresh(
      durable.refresh_token,
      group.resource,
    );
    expect(refreshResponse15.status).toBe(200);
  } finally {
    await client.close();
  }
});

test("an unread protocol response does not hold issuance or live group mutations", async ({
  installation,
  page,
}) => {
  const fixture = await consumerInstallation(installation);
  const group = await fixture.group("Response transfer");
  const client = await controlledClient(installation.url);
  let held: import("node:http").IncomingMessage | undefined;
  try {
    const first = await client.enroll(page, group.resource, group.password);
    const second = await client.enroll(page, group.resource);
    const headersReceived = new Promise<void>((resolve, reject) => {
      const request = httpRequest(
        `${installation.url}/oauth/token`,
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
        },
        (response) => {
          held = response;
          response.pause();
          expect(response.statusCode).toBe(200);
          resolve();
        },
      );
      request.on("error", reject);
      request.end(
        new URLSearchParams({
          grant_type: "refresh_token",
          client_id: client.id,
          refresh_token: first.refresh_token,
          resource: group.resource,
        }).toString(),
      );
    });
    await headersReceived;
    const start = Date.now();
    const refreshResponse16 = await client.refresh(
      second.refresh_token,
      group.resource,
    );
    expect(refreshResponse16.status).toBe(200);
    const renamed = await fetch(
      `${installation.url}/api/management/v1/access-groups/${group.id}`,
      {
        method: "PATCH",
        headers: fixture.headers,
        body: JSON.stringify({
          name: "Response transfer renamed",
          revision: group.revision,
        }),
      },
    );
    expect(renamed.status).toBe(200);
    expect(Date.now() - start).toBeLessThan(2000);
    held?.resume();
    const authorizationList5 = await fixture.authorizations(group.id);
    expect(
      authorizationList5.filter((item) => item.status === "active"),
    ).toHaveLength(2);
  } finally {
    held?.destroy();
    await client.close();
  }
});

test("browser OAuth clients can read non-credentialed DCR responses after preflight", async ({
  installation,
  page,
}) => {
  await consumerInstallation(installation);
  const client = await controlledClient(installation.url);
  try {
    await page.goto(client.redirect);
    const registration = await page.evaluate(
      async ({ origin, redirect }) => {
        const response = await fetch(`${origin}/oauth/register`, {
          method: "POST",
          credentials: "omit",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            application_type: "native",
            redirect_uris: [redirect],
            token_endpoint_auth_method: "none",
            client_name: "Browser DCR",
          }),
        });
        const metadata = await response.json();
        return {
          status: response.status,
          clientId: metadata.client_id,
          secret: metadata.client_secret,
          credentials: response.headers.get("access-control-allow-credentials"),
        };
      },
      { origin: installation.url, redirect: client.redirect },
    );
    expect(registration.status).toBe(201);
    expect(registration.clientId).toBeTruthy();
    expect(registration.secret).toBeUndefined();
    expect(registration.credentials).toBeNull();
  } finally {
    await client.close();
  }
});

test("an idle restarted installation removes registration thirty days after its final reference was revoked", async ({
  installation,
  page,
}) => {
  const fixture = await consumerInstallation(installation);
  const group = await fixture.group("Unreferenced deadline");
  const client = await controlledClient(installation.url);
  try {
    const tokens = await client.enroll(page, group.resource, group.password);
    const revoked = await fetch(`${installation.url}/oauth/revoke`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: client.id,
        token: tokens.refresh_token,
      }),
    });
    expect(revoked.status).toBe(200);
    await fixture.server.stop();
    await installation.advanceClock(31 * 86400_000);
    const restarted = fixture.serve();
    await restarted.ready();
    const attempt = await fetch(client.authorization(group.resource).url, {
      redirect: "manual",
    });
    expect(attempt.status).toBe(400);
  } finally {
    await client.close();
  }
});
