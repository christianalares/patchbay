import { httpRequest } from "./http.js";
import { expect, test } from "./installation.js";

const identifier = "owner@example.test";
const password = "A long owner password 123!";

function browserHeaders(origin: string) {
  return {
    Origin: origin,
    "Content-Type": "application/json",
    "X-Patchbay-Request": "1",
  };
}

test("local Owner setup persists and normal login protects management until logout", async ({
  installation,
}) => {
  const setup = await installation
    .launch(
      [
        "owner",
        "setup",
        "--data-dir",
        installation.dataDir,
        "--identifier",
        " OWNER@example.test ",
        "--password-stdin",
        "--json",
      ],
      false,
      password,
    )
    .result();
  expect(setup.code).toBe(0);
  expect(JSON.parse(setup.stdout)).toMatchObject({ setup: "complete" });
  expect(setup.stdout + setup.stderr).not.toContain(password);

  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  expect((await installation.status()).setup).toBe("complete");
  const endpoint = `${installation.url}/api/management/v1/owner`;
  expect((await fetch(endpoint)).status).toBe(401);

  const response = await fetch(`${installation.url}/api/auth/sign-in/email`, {
    method: "POST",
    headers: browserHeaders(installation.url),
    body: JSON.stringify({ email: identifier, password }),
  });
  expect(response.status).toBe(200);
  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  expect(cookie).toContain("patchbay-owner");
  expect((await fetch(endpoint, { headers: { Cookie: cookie } })).status).toBe(
    200,
  );
  await server.stop();
  const restarted = installation.serve(["--origin", installation.url]);
  await restarted.ready();
  expect((await fetch(endpoint, { headers: { Cookie: cookie } })).status).toBe(
    200,
  );
  const logout = await fetch(`${installation.url}/api/auth/sign-out`, {
    method: "POST",
    headers: { ...browserHeaders(installation.url), Cookie: cookie },
    body: "{}",
  });
  expect(logout.status).toBe(200);
  expect((await fetch(endpoint, { headers: { Cookie: cookie } })).status).toBe(
    401,
  );
});

test("a private bootstrap code enables browser setup, preserves failed input and cannot be reused", async ({
  installation,
  page,
}) => {
  const output = `${installation.directory}/setup-code`;
  const bootstrap = await installation
    .launch([
      "owner",
      "bootstrap",
      "--data-dir",
      installation.dataDir,
      "--output",
      output,
      "--json",
    ])
    .result();
  expect(bootstrap.code).toBe(0);
  const { readFile, stat } = await import("node:fs/promises");
  const code = (await readFile(output, "utf8")).trim();
  expect((await stat(output)).mode & 0o777).toBe(0o600);
  expect(bootstrap.stdout + bootstrap.stderr).not.toContain(code);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  await page.goto(`${installation.url}/setup`);
  await page.getByLabel("Setup code", { exact: true }).fill("pb_setup_wrong");
  await page.getByLabel("Owner identifier", { exact: true }).fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create Owner" }).click();
  await expect(page.getByRole("alert")).toContainText("invalid or expired");
  await expect(
    page.getByLabel("Owner identifier", { exact: true }),
  ).toHaveValue(identifier);
  await expect(page.getByLabel("Password", { exact: true })).toHaveValue(
    password,
  );
  await expect(page.getByLabel("Setup code", { exact: true })).toHaveValue(
    "pb_setup_wrong",
  );
  await page.getByLabel("Setup code", { exact: true }).fill(code);
  await page.getByRole("button", { name: "Create Owner" }).click();
  await expect(page).toHaveURL(`${installation.url}/login`);
  expect((await installation.status()).setup).toBe("complete");
  const repeat = await fetch(`${installation.url}/api/owner/setup`, {
    method: "POST",
    headers: browserHeaders(installation.url),
    body: JSON.stringify({ code, identifier, password }),
  });
  expect(repeat.status).toBe(409);
});

test("anonymous dashboard redirects, failed login retains fields and browser sign-out blocks protected content", async ({
  installation,
  page,
}) => {
  const created = await installation
    .launch(
      [
        "owner",
        "setup",
        "--data-dir",
        installation.dataDir,
        "--identifier",
        identifier,
        "--password-stdin",
      ],
      false,
      password,
    )
    .result();
  expect(created.code).toBe(0);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  await page.goto(`${installation.url}/connections`);
  await expect(page).toHaveURL(/\/login/);
  await expect(
    page.getByRole("heading", { name: "Connections", exact: true }),
  ).toHaveCount(0);
  await page.getByLabel("Owner identifier", { exact: true }).fill(identifier);
  await page
    .getByLabel("Password", { exact: true })
    .fill("wrong password retained");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "identifier or password is incorrect",
  );
  await expect(page.getByLabel("Password", { exact: true })).toHaveValue(
    "wrong password retained",
  );
  await expect(
    page.getByLabel("Owner identifier", { exact: true }),
  ).toHaveValue(identifier);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Connections", exact: true }),
  ).toBeVisible();
  await page.route("**/api/auth/sign-out", (route) => route.abort());
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Sign-out could not be confirmed",
  );
  await expect(
    page.getByRole("heading", { name: "Connections", exact: true }),
  ).toBeVisible();
  await page.unroute("**/api/auth/sign-out");
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto(`${installation.url}/connections`);
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByText(`Signed in as ${identifier}`)).toHaveCount(0);
});

test("Owner browser authority rejects forged mutations and consumer credentials at every HTTP entry", async ({
  installation,
}) => {
  const { readFile } = await import("node:fs/promises");
  const output = `${installation.directory}/bootstrap`;
  const issued = await installation
    .launch([
      "owner",
      "bootstrap",
      "--data-dir",
      installation.dataDir,
      "--output",
      output,
      "--json",
    ])
    .result();
  expect(issued.code).toBe(0);
  const code = (await readFile(output, "utf8")).trim();
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const getSession = await httpRequest(
    `${installation.url}/api/auth/get-session`,
  );
  expect(getSession.status).toBe(200);
  expect(await getSession.json()).toBeNull();

  const invalidHeaders: Array<Record<string, string | undefined>> = [
    { Origin: undefined },
    { Origin: "null" },
    { Origin: "https://foreign.example" },
    { "Sec-Fetch-Site": "cross-site" },
    { "X-Patchbay-Request": undefined },
    { "Content-Type": "text/plain" },
    { Authorization: "Bearer consumer-token" },
    { Host: "foreign.example" },
  ];
  for (const path of ["/api/owner/setup", "/api/auth/sign-in/email"]) {
    for (const invalid of invalidHeaders) {
      const headers = new Headers(browserHeaders(installation.url));
      for (const [name, value] of Object.entries(invalid)) {
        if (value === undefined) {
          headers.delete(name);
        } else {
          headers.set(name, value);
        }
      }
      const response = await httpRequest(`${installation.url}${path}`, {
        method: "POST",
        headers,
        body: JSON.stringify({ code, identifier, email: identifier, password }),
      });
      expect(response.status, `${path}: ${JSON.stringify(invalid)}`).toBe(403);
    }
  }
  expect((await installation.status()).setup).toBe("required");
  const setup = await httpRequest(`${installation.url}/api/owner/setup`, {
    method: "POST",
    headers: browserHeaders(installation.url),
    body: JSON.stringify({ code, identifier, password }),
  });
  expect(setup.status).toBe(200);
  const login = await httpRequest(
    `${installation.url}/api/auth/sign-in/email`,
    {
      method: "POST",
      headers: browserHeaders(installation.url),
      body: JSON.stringify({ email: identifier, password }),
    },
  );
  expect(login.status).toBe(200);
  expect(await login.json()).toEqual({ success: true });
  const cookie = login.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  for (const invalid of invalidHeaders) {
    const headers = new Headers({
      ...browserHeaders(installation.url),
      Cookie: cookie,
    });
    for (const [name, value] of Object.entries(invalid)) {
      if (value === undefined) {
        headers.delete(name);
      } else {
        headers.set(name, value);
      }
    }
    const response = await httpRequest(
      `${installation.url}/api/auth/sign-out`,
      { method: "POST", headers, body: "{}" },
    );
    expect(response.status).toBe(403);
  }
  for (const path of [
    "sign-up/email",
    "request-password-reset",
    "reset-password",
    "change-password",
    "change-email",
    "update-user",
    "sign-in/email/",
    "revoke-sessions",
  ]) {
    const response = await httpRequest(`${installation.url}/api/auth/${path}`, {
      method: "POST",
      headers: { ...browserHeaders(installation.url), Cookie: cookie },
      body: JSON.stringify({ email: identifier, password }),
    });
    expect(response.status, path).toBe(404);
  }
  expect(
    (
      await httpRequest(`${installation.url}/api/auth/sign-out`, {
        headers: { Cookie: cookie },
      })
    ).status,
  ).toBe(404);
  const management = `${installation.url}/api/management/v1/owner`;
  for (const headers of [
    { Authorization: "Bearer consumer-token" },
    { Cookie: "consumer-session=untrusted" },
    { Cookie: cookie, Authorization: "Bearer anything" },
  ]) {
    expect((await httpRequest(management, { headers })).status).toBe(401);
  }
  expect(
    (await httpRequest(management, { headers: { Cookie: cookie } })).status,
  ).toBe(200);
  expect(
    (
      await httpRequest(management, {
        headers: {
          Cookie: cookie,
          Host: "foreign.example",
          "X-Forwarded-Host": new URL(installation.url).host,
        },
      })
    ).status,
  ).toBe(403);
});

test("replaced bootstrap codes fail and simultaneous valid submissions have one durable winner", async ({
  installation,
}) => {
  const { readFile } = await import("node:fs/promises");
  async function issue(name: string) {
    const output = `${installation.directory}/${name}`;
    const result = await installation
      .launch([
        "owner",
        "bootstrap",
        "--data-dir",
        installation.dataDir,
        "--output",
        output,
        "--json",
      ])
      .result();
    expect(result.code).toBe(0);
    return (await readFile(output, "utf8")).trim();
  }
  const oldCode = await issue("old");
  const code = await issue("current");
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  function setup(enteredCode: string) {
    return fetch(`${installation.url}/api/owner/setup`, {
      method: "POST",
      headers: browserHeaders(installation.url),
      body: JSON.stringify({ code: enteredCode, identifier, password }),
    });
  }
  expect((await setup(oldCode)).status).toBe(400);
  const results = await Promise.all([setup(code), setup(code)]);
  expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
  await server.stop();
  const repeatCli = await installation
    .launch(
      [
        "owner",
        "setup",
        "--data-dir",
        installation.dataDir,
        "--identifier",
        "other@example.test",
        "--password-stdin",
        "--json",
      ],
      false,
      "short",
    )
    .result();
  expect(repeatCli.code).toBe(1);
  expect(JSON.parse(repeatCli.stderr).error.code).toBe("SETUP_COMPLETE");
  const reissue = await installation
    .launch([
      "owner",
      "bootstrap",
      "--data-dir",
      installation.dataDir,
      "--output",
      `${installation.directory}/repeat`,
    ])
    .result();
  expect(reissue.code).toBe(1);
  expect(JSON.parse(reissue.stderr).error.code).toBe("SETUP_COMPLETE");
  const restarted = installation.serve(["--origin", installation.url]);
  await restarted.ready();
  expect((await installation.status()).setup).toBe("complete");
  expect((await setup(code)).status).toBe(409);
});

test("expired bootstrap codes and seven-day absolute Owner sessions fail at their public boundaries", async ({
  installation,
}) => {
  await installation.advanceClock(0);
  const { readFile } = await import("node:fs/promises");
  async function issue(name: string) {
    const path = `${installation.directory}/${name}`;
    const result = await installation
      .launch([
        "owner",
        "bootstrap",
        "--data-dir",
        installation.dataDir,
        "--output",
        path,
        "--json",
      ])
      .result();
    expect(result.code).toBe(0);
    return (await readFile(path, "utf8")).trim();
  }
  const expired = await issue("expired-code");
  await installation.advanceClock(16 * 60_000);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  function setup(code: string) {
    return fetch(`${installation.url}/api/owner/setup`, {
      method: "POST",
      headers: browserHeaders(installation.url),
      body: JSON.stringify({ code, identifier, password }),
    });
  }
  expect((await setup(expired)).status).toBe(400);
  expect((await installation.status()).setup).toBe("required");
  await server.stop();
  const current = await issue("current-code");
  const restarted = installation.serve(["--origin", installation.url]);
  await restarted.ready();
  expect((await setup(current)).status).toBe(200);
  const login = await fetch(`${installation.url}/api/auth/sign-in/email`, {
    method: "POST",
    headers: browserHeaders(installation.url),
    body: JSON.stringify({ email: identifier, password }),
  });
  expect(login.status).toBe(200);
  const cookies = login.headers.getSetCookie();
  expect(cookies.join(";")).toContain("Max-Age=604800");
  const cookie = cookies.map((value) => value.split(";")[0]).join("; ");
  await installation.advanceClock(6 * 86_400_000);
  const stillValid = await fetch(
    `${installation.url}/api/management/v1/owner`,
    { headers: { Cookie: cookie } },
  );
  expect(stillValid.status).toBe(200);
  expect(stillValid.headers.getSetCookie()).toEqual([]);
  await installation.advanceClock(2 * 86_400_000);
  expect(
    (
      await fetch(`${installation.url}/api/management/v1/owner`, {
        headers: { Cookie: cookie },
      })
    ).status,
  ).toBe(401);
  const staleSession = await fetch(`${installation.url}/api/auth/get-session`, {
    headers: { Cookie: cookie },
  });
  expect(staleSession.status).toBe(200);
  expect(await staleSession.json()).toBeNull();
});

test("password verification throttling is safe, survives restart and ignores forwarded peer claims", async ({
  installation,
}) => {
  await installation.advanceClock(0);
  const created = await installation
    .launch(
      [
        "owner",
        "setup",
        "--data-dir",
        installation.dataDir,
        "--identifier",
        identifier,
        "--password-stdin",
      ],
      false,
      password,
    )
    .result();
  expect(created.code).toBe(0);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  async function login(
    email: string,
    secret: string,
    forwardedPeer = "192.0.2.1",
  ) {
    return fetch(`${installation.url}/api/auth/sign-in/email`, {
      method: "POST",
      headers: {
        ...browserHeaders(installation.url),
        "X-Forwarded-For": forwardedPeer,
      },
      body: JSON.stringify({ email, password: secret }),
    });
  }
  const unknown = await login("unknown@example.test", "wrong secret");
  const incorrect = await login(identifier, "wrong secret");
  expect(unknown.status).toBe(401);
  expect(await unknown.json()).toEqual(await incorrect.json());
  for (let attempt = 2; attempt < 10; attempt += 1) {
    const failed = await login(
      identifier,
      "wrong secret",
      `192.0.2.${attempt}`,
    );
    expect(failed.status).toBe(401);
  }
  const throttled = await login(identifier, password);
  expect(throttled.status).toBe(429);
  expect(Number(throttled.headers.get("retry-after"))).toBeGreaterThan(0);
  expect(await throttled.text()).not.toContain(password);
  await server.stop();
  const restarted = installation.serve(["--origin", installation.url]);
  await restarted.ready();
  expect((await login(identifier, password)).status).toBe(429);
  await installation.advanceClock(301_000);
  expect((await login(identifier, password)).status).toBe(200);
});

test("setup proof budget persists separately from password login and admits retry after its window", async ({
  installation,
}) => {
  await installation.advanceClock(0);
  const { readFile } = await import("node:fs/promises");
  const output = `${installation.directory}/code`;
  const issued = await installation
    .launch([
      "owner",
      "bootstrap",
      "--data-dir",
      installation.dataDir,
      "--output",
      output,
    ])
    .result();
  expect(issued.code).toBe(0);
  const code = (await readFile(output, "utf8")).trim();
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  function setup(entered: string) {
    return fetch(`${installation.url}/api/owner/setup`, {
      method: "POST",
      headers: browserHeaders(installation.url),
      body: JSON.stringify({ code: entered, identifier, password }),
    });
  }
  for (let attempt = 0; attempt < 10; attempt += 1) {
    expect((await setup("wrong")).status).toBe(400);
  }
  expect((await setup(code)).status).toBe(429);
  expect((await installation.status()).setup).toBe("required");
  await server.stop();
  const restarted = installation.serve(["--origin", installation.url]);
  await restarted.ready();
  expect((await setup(code)).status).toBe(429);
  await installation.advanceClock(301_000);
  expect((await setup(code)).status).toBe(200);
  const login = await fetch(`${installation.url}/api/auth/sign-in/email`, {
    method: "POST",
    headers: browserHeaders(installation.url),
    body: JSON.stringify({ email: identifier, password }),
  });
  expect(login.status).toBe(200);
});

test("browser auth rejects bearer proofs and malformed authorities instead of treating them as sessions", async ({
  installation,
}) => {
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const bearer = await httpRequest(`${installation.url}/api/auth/get-session`, {
    headers: { Authorization: "Bearer consumer-token" },
  });
  expect(bearer.status).toBe(403);
  const malformed = await httpRequest(`${installation.url}/login`, {
    headers: { Host: "[:::]" },
  });
  expect(malformed.status).toBe(400);
});

test("TLS termination preserves canonical HTTPS authority and Secure Owner cookies over an HTTP backend", async ({
  installation,
}) => {
  const created = await installation
    .launch(
      [
        "owner",
        "setup",
        "--data-dir",
        installation.dataDir,
        "--identifier",
        identifier,
        "--password-stdin",
      ],
      false,
      password,
    )
    .result();
  expect(created.code).toBe(0);
  const { createTlsProxy } = await import("./tls-proxy.js");
  const proxy = await createTlsProxy(installation.directory, installation.url);
  try {
    const server = installation.serve(["--origin", proxy.origin]);
    await server.ready();
    const response = await proxy.request("/api/auth/sign-in/email", {
      method: "POST",
      headers: {
        ...browserHeaders(proxy.origin),
        "X-Forwarded-Host": "attacker.example",
        "X-Forwarded-Proto": "http",
        Forwarded: "for=192.0.2.10;host=attacker.example;proto=http",
      },
      body: JSON.stringify({ email: identifier, password }),
    });
    expect(response.status).toBe(200);
    const cookies = response.headers.getSetCookie();
    const tokenCookie = cookies.find((cookie) =>
      cookie.includes("session_token"),
    );
    expect(tokenCookie).toContain("__Secure-patchbay-owner");
    expect(tokenCookie).toContain("Secure");
    expect(tokenCookie).toContain("HttpOnly");
    expect(tokenCookie).toContain("SameSite=Lax");
    expect(tokenCookie).not.toContain("Domain=");
    const cookie = cookies.map((value) => value.split(";")[0]).join("; ");
    expect(
      (
        await proxy.request("/api/management/v1/owner", {
          headers: { Cookie: cookie },
        })
      ).status,
    ).toBe(200);
    const wrongHost = await proxy.request("/api/management/v1/owner", {
      headers: {
        Cookie: cookie,
        Host: new URL(installation.url).host,
        "X-Forwarded-Host": new URL(proxy.origin).host,
        "X-Forwarded-Proto": "https",
      },
    });
    expect(wrongHost.status).toBe(403);
  } finally {
    await proxy.close();
  }
});

test("failed setup writes preserve the previous code and local creation requires the stopped-server lock", async ({
  installation,
}) => {
  const { readFile } = await import("node:fs/promises");
  const { tryCatch } = await import("@patchbay/utils");
  const output = `${installation.directory}/recoverable-code`;
  const issued = await installation
    .launch([
      "owner",
      "bootstrap",
      "--data-dir",
      installation.dataDir,
      "--output",
      output,
    ])
    .result();
  expect(issued.code).toBe(0);
  const code = (await readFile(output, "utf8")).trim();
  const faulted = installation.serve(["--origin", installation.url], 32);
  await faulted.ready();
  const [error, response] = await tryCatch(() =>
    fetch(`${installation.url}/api/owner/setup`, {
      method: "POST",
      headers: browserHeaders(installation.url),
      body: JSON.stringify({ code, identifier, password }),
    }),
  );
  expect(error !== null || response?.status !== 200).toBe(true);
  await faulted.stop();
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  expect((await installation.status()).setup).toBe("required");
  const local = await installation
    .launch(
      [
        "owner",
        "setup",
        "--data-dir",
        installation.dataDir,
        "--identifier",
        identifier,
        "--password-stdin",
        "--json",
      ],
      false,
      password,
    )
    .result();
  expect(local.code).toBe(1);
  expect(local.stderr).toContain("INSTALLATION_BUSY");
  const retried = await fetch(`${installation.url}/api/owner/setup`, {
    method: "POST",
    headers: browserHeaders(installation.url),
    body: JSON.stringify({ code, identifier, password }),
  });
  expect(retried.status).toBe(200);
  expect((await installation.status()).setup).toBe("complete");
});

test("direct Start setup calls retain their own same-origin and custom-header protections", async ({
  installation,
  page,
}) => {
  const output = `${installation.directory}/code`;
  const issued = await installation
    .launch([
      "owner",
      "bootstrap",
      "--data-dir",
      installation.dataDir,
      "--output",
      output,
    ])
    .result();
  expect(issued.code).toBe(0);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  await page.goto(`${installation.url}/setup`);
  await page.getByLabel("Setup code", { exact: true }).fill("wrong-code");
  await page.getByLabel("Owner identifier", { exact: true }).fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(password);
  const sent = page.waitForRequest(
    (request) =>
      request.url().includes("/_serverFn/") && request.method() === "POST",
  );
  await page.getByRole("button", { name: "Create Owner" }).click();
  const original = await sent;
  const body = original.postData();
  if (!body) {
    throw new Error("Expected the browser setup request body");
  }
  await expect(page.getByRole("alert")).toContainText("invalid or expired");
  const originalHeaders = await original.allHeaders();
  const foreignOrigin = new Headers(originalHeaders);
  foreignOrigin.set("origin", "https://foreign.example");
  const foreignHost = new Headers(originalHeaders);
  foreignHost.set("host", "foreign.example");
  const missingHeader = new Headers(originalHeaders);
  missingHeader.delete("x-patchbay-request");
  for (const headers of [foreignOrigin, foreignHost, missingHeader]) {
    const response = await httpRequest(original.url(), {
      method: "POST",
      headers,
      body,
    });
    expect([200, 403]).toContain(response.status);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    if (response.status === 200) {
      expect(await response.text()).toContain("FORBIDDEN");
    }
  }
  expect((await installation.status()).setup).toBe("required");
});

test("Owner pages, protocol reads and denied administration prevent caching and referrer disclosure", async ({
  installation,
}) => {
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  for (const path of [
    "/login",
    "/setup",
    "/api/auth/get-session",
    "/api/management/v1/owner",
  ]) {
    const response = await httpRequest(`${installation.url}${path}`);
    expect(response.headers.get("cache-control"), path).toBe("no-store");
    expect(response.headers.get("referrer-policy"), path).toBe("no-referrer");
  }
});
