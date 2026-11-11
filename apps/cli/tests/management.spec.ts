import { expect, test } from "./installation.js";
import {
  browserHeaders,
  identifier,
  issue,
  login,
  password,
} from "./management.js";
import { upstreamFixture } from "./upstream.js";

test("an Owner issues an independent Management Credential and manages a Connection online", async ({
  installation,
}) => {
  const ownerSetupResult = await installation.setupOwner(identifier, password);
  expect(ownerSetupResult.code).toBe(0);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const cookie = await login(installation.url);
  const issued = await issue(installation.url, cookie);
  expect(issued.token).toMatch(/^pb_manage_[a-f0-9]{32}\.[A-Za-z0-9_-]{43}$/);
  const headers = {
    Authorization: `Bearer ${issued.token}`,
    "Content-Type": "application/json",
  };
  const owner = await fetch(`${installation.url}/api/management/v1/owner`, {
    headers,
  });
  expect(owner.status).toBe(200);
  const ownerBody = await owner.json();
  const installationStatus = await installation.status();
  expect(ownerBody).toMatchObject({
    installationId: installationStatus.installationId,
    identifier,
  });
  const fixture = await upstreamFixture();
  try {
    const created = await fetch(
      `${installation.url}/api/management/v1/connections`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          name: "Memories Laptop",
          providerName: "Memories",
          endpoint: fixture.endpoint,
          network: "internal",
          allowPlaintextCredentials: true,
          protocolVersion: "2026-07-28",
          credential: { type: "bearer", secret: "upstream-account-canary" },
        }),
      },
    );
    expect(created.status).toBe(200);
    const connection = await created.json();
    const probed = await fetch(
      `${installation.url}/api/management/v1/connections/${connection.id}/probe`,
      { method: "POST", headers, body: "{}" },
    );
    expect(probed.status).toBe(200);
    const probedBody = await probed.json();
    expect(probedBody).toMatchObject({
      connectionId: connection.id,
      tools: [{ name: "search", available: true }],
    });
    expect(
      fixture.calls.some(
        (call) => call.authorization === "Bearer upstream-account-canary",
      ),
    ).toBe(true);
    expect(fixture.calls.every((call) => call.cookie === undefined)).toBe(true);
    const listed = await fetch(
      `${installation.url}/api/management/v1/credentials`,
      { headers },
    );
    const text = await listed.text();
    expect(listed.status).toBe(200);
    expect(text).not.toContain(issued.token);
    expect(text).not.toContain("digest");
    expect(JSON.parse(text)).toMatchObject([
      { id: issued.credential.id, label: "Laptop" },
    ]);
  } finally {
    await fixture.close();
  }
});

test("a target-bound CLI profile manages every current Connection operation without Owner password", async ({
  installation,
}) => {
  const ownerSetupResult = await installation.setupOwner(identifier, password);
  expect(ownerSetupResult.code).toBe(0);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const cookie = await login(installation.url);
  const issued = await issue(installation.url, cookie);
  const { join } = await import("node:path");
  const cliDir = join(installation.directory, "cli");
  const enrollment = await installation
    .launch(
      [
        "auth",
        "login",
        "--url",
        installation.url,
        "--profile",
        "laptop",
        "--cli-dir",
        cliDir,
        "--token-stdin",
        "--json",
      ],
      false,
      issued.token,
    )
    .result();
  expect(enrollment.code, enrollment.stderr).toBe(0);
  expect(enrollment.stdout + enrollment.stderr).not.toContain(issued.token);
  const fixture = await upstreamFixture();
  async function command(operation: string, input?: unknown, id?: string) {
    const result = await installation
      .launch(
        [
          "connection",
          operation,
          "--profile",
          "laptop",
          "--cli-dir",
          cliDir,
          "--json",
          ...(input ? ["--input-stdin"] : []),
          ...(id ? ["--id", id] : []),
        ],
        false,
        input ? JSON.stringify(input) : undefined,
      )
      .result();
    expect(result.code, result.stderr).toBe(0);
    expect(result.stdout + result.stderr).not.toContain(issued.token);
    return JSON.parse(result.stdout);
  }
  try {
    const created = await command("create", {
      connection: {
        name: "Memories Remote",
        providerName: "Memories",
        endpoint: fixture.endpoint,
        network: "internal",
        allowPlaintextCredentials: true,
        protocolVersion: "2026-07-28",
        credential: { type: "bearer", secret: "upstream-account-canary" },
      },
    });
    const listedConnections = await command("list");
    expect(listedConnections).toMatchObject([{ id: created.id }]);
    const inspectedConnection = await command("inspect", undefined, created.id);
    expect(inspectedConnection).toMatchObject({
      ...created,
      tools: [],
    });
    const {
      catalog,
      sourceIdentity: _sourceIdentity,
      credentialScopes: _credentialScopes,
      ...editableConnection
    } = created;
    expect(catalog).toBeNull();
    const updated = await command(
      "edit",
      {
        connection: {
          ...editableConnection,
          name: "Memories Updated",
          credential: { type: "bearer" },
        },
      },
      created.id,
    );
    expect(updated.name).toBe("Memories Updated");
    const probeResult = await command("probe", undefined, created.id);
    expect(probeResult).toMatchObject({
      connectionId: created.id,
      tools: [{ name: "search" }],
    });
    const connectionResult = await command(
      "remove",
      { revision: updated.revision },
      created.id,
    );
    expect(connectionResult).toMatchObject({ removed: true });
    const listedConnections2 = await command("list");
    expect(listedConnections2).toEqual([]);
    const { stat } = await import("node:fs/promises");
    const fileInfo = await stat(cliDir);
    expect(fileInfo.mode & 0o777).toBe(0o700);
    const logout = await installation
      .launch([
        "auth",
        "logout",
        "--profile",
        "laptop",
        "--cli-dir",
        cliDir,
        "--json",
      ])
      .result();
    expect(logout.code, logout.stderr).toBe(0);
    const ownerResponse = await fetch(
      `${installation.url}/api/management/v1/owner`,
      {
        headers: { Authorization: `Bearer ${issued.token}` },
      },
    );
    expect(ownerResponse.status).toBe(401);
  } finally {
    await fixture.close();
  }
});

test("Management Credential alone cannot issue authority or change Owner credentials", async ({
  installation,
}) => {
  const ownerSetupResult = await installation.setupOwner(identifier, password);
  expect(ownerSetupResult.code).toBe(0);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const cookie = await login(installation.url);
  const issued = await issue(installation.url, cookie);
  const headers = {
    Authorization: `Bearer ${issued.token}`,
    "Content-Type": "application/json",
  };
  for (const [path, input] of [
    ["credentials", { label: "Unproved" }],
    [
      "owner/change",
      {
        identifier: "other@example.test",
        password: "replacement-owner-password",
      },
    ],
  ] as const) {
    const response = await fetch(
      `${installation.url}/api/management/v1/${path}`,
      { method: "POST", headers, body: JSON.stringify(input) },
    );
    expect(response.status).toBe(403);
  }
  const owner = await fetch(`${installation.url}/api/management/v1/owner`, {
    headers,
  });
  const ownerBody = await owner.json();
  expect(ownerBody).toMatchObject({ identifier });
});

test("invalid credentials are uniform and independent revocation preserves browsers and other credentials", async ({
  installation,
}) => {
  const ownerSetupResult = await installation.setupOwner(identifier, password);
  expect(ownerSetupResult.code).toBe(0);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const cookie = await login(installation.url);
  const first = await issue(installation.url, cookie, "Laptop");
  const second = await issue(installation.url, cookie, "Automation");
  const endpoint = `${installation.url}/api/management/v1/owner`;
  const invalids = [
    "pb_setup_wrong-purpose",
    "consumer-access-token",
    `pb_manage_${"0".repeat(32)}.${"A".repeat(43)}`,
    first.token.slice(0, -1) + (first.token.endsWith("A") ? "B" : "A"),
  ];
  let expectedFailure: unknown;
  for (const token of invalids) {
    const response = await fetch(endpoint, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(401);
    const failure = await response.json();
    if (expectedFailure === undefined) {
      expectedFailure = failure;
    }
    expect(failure).toEqual(expectedFailure);
  }
  const ambiguous = await fetch(endpoint, {
    headers: { Authorization: `Bearer ${first.token}`, Cookie: cookie },
  });
  expect(ambiguous.status).toBe(401);
  const revoke = await fetch(
    `${installation.url}/api/management/v1/credentials/${first.credential.id}/revoke`,
    {
      method: "POST",
      headers: browserHeaders(installation.url, cookie),
      body: "{}",
    },
  );
  expect(revoke.status).toBe(200);
  const revoked = await fetch(endpoint, {
    headers: { Authorization: `Bearer ${first.token}` },
  });
  expect(revoked.status).toBe(401);
  const revokedBody = await revoked.json();
  expect(revokedBody).toEqual(expectedFailure);
  const ownerResponse = await fetch(endpoint, {
    headers: { Authorization: `Bearer ${second.token}` },
  });
  expect(ownerResponse.status).toBe(200);
  const otherBrowserResponse = await fetch(endpoint, {
    headers: { Cookie: cookie },
  });
  expect(otherBrowserResponse.status).toBe(200);
  const logoutAll = await fetch(
    `${installation.url}/api/management/v1/owner/logout-all`,
    {
      method: "POST",
      headers: browserHeaders(installation.url, cookie),
      body: "{}",
    },
  );
  expect(logoutAll.status).toBe(200);
  const signedOutBrowserResponse = await fetch(endpoint, {
    headers: { Cookie: cookie },
  });
  expect(signedOutBrowserResponse.status).toBe(401);
  const remainingCredentialResponse = await fetch(endpoint, {
    headers: { Authorization: `Bearer ${second.token}` },
  });
  expect(remainingCredentialResponse.status).toBe(200);
});

test("Management Credential survives restart and expires at its absolute selected lifetime", async ({
  installation,
}) => {
  await installation.advanceClock(0);
  const ownerSetupResult = await installation.setupOwner(identifier, password);
  expect(ownerSetupResult.code).toBe(0);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const cookie = await login(installation.url);
  const issued = await issue(installation.url, cookie, "One day", 1);
  const headers = { Authorization: `Bearer ${issued.token}` };
  const endpoint = `${installation.url}/api/management/v1/owner`;
  await server.stop();
  const restarted = installation.serve(["--origin", installation.url]);
  await restarted.ready();
  const ownerResponse = await fetch(endpoint, { headers });
  expect(ownerResponse.status).toBe(200);
  await installation.advanceClock(86_400_001);
  const expired = await fetch(endpoint, { headers });
  expect(expired.status).toBe(401);
  const unexpiredBrowserResponse = await fetch(endpoint, {
    headers: { Cookie: cookie },
  });
  expect(unexpiredBrowserResponse.status).toBe(200);
  const beyondLimit = await fetch(
    `${installation.url}/api/management/v1/credentials`,
    {
      method: "POST",
      headers: browserHeaders(installation.url, cookie),
      body: JSON.stringify({ password, label: "Too long", days: 91 }),
    },
  );
  expect(beyondLimit.status).toBe(400);
});

test("credential changes allow one concurrent winner and revoke all prior Owner authority", async ({
  installation,
}) => {
  const ownerSetupResult = await installation.setupOwner(identifier, password);
  expect(ownerSetupResult.code).toBe(0);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const cookie = await login(installation.url);
  const first = await issue(installation.url, cookie, "First");
  const second = await issue(installation.url, cookie, "Second");
  const outcomes = await Promise.all(
    ["a", "b"].map(async (suffix) => {
      const response = await fetch(
        `${installation.url}/api/management/v1/owner/change`,
        {
          method: "POST",
          headers: browserHeaders(installation.url, cookie),
          body: JSON.stringify({
            identifier: `${suffix}@example.test`,
            password: `replacement-password-${suffix}`,
            currentPassword: password,
          }),
        },
      );
      return { suffix, status: response.status };
    }),
  );
  expect(outcomes.map((outcome) => outcome.status).sort()).toEqual([200, 401]);
  for (const headers of [
    { Cookie: cookie },
    { Authorization: `Bearer ${first.token}` },
    { Authorization: `Bearer ${second.token}` },
  ]) {
    const ownerResponse = await fetch(
      `${installation.url}/api/management/v1/owner`,
      { headers },
    );
    expect(ownerResponse.status).toBe(401);
  }
  const winner = outcomes.find((outcome) => outcome.status === 200);
  expect(winner).toBeDefined();
  const oldLogin = await fetch(`${installation.url}/api/auth/sign-in/email`, {
    method: "POST",
    headers: browserHeaders(installation.url),
    body: JSON.stringify({ email: identifier, password }),
  });
  expect(oldLogin.status).toBe(401);
  const freshLogin = await fetch(`${installation.url}/api/auth/sign-in/email`, {
    method: "POST",
    headers: browserHeaders(installation.url),
    body: JSON.stringify({
      email: `${winner?.suffix}@example.test`,
      password: `replacement-password-${winner?.suffix}`,
    }),
  });
  expect(freshLogin.status).toBe(200);
});

test("step-up attempts share the durable login budget before verification", async ({
  installation,
}) => {
  await installation.advanceClock(0);
  const ownerSetupResult = await installation.setupOwner(identifier, password);
  expect(ownerSetupResult.code).toBe(0);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const cookie = await login(installation.url);
  const issued = await issue(installation.url, cookie);
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const response = await fetch(
      `${installation.url}/api/management/v1/credentials`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${issued.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          label: "Wrong proof",
          password: "incorrect-password-canary",
        }),
      },
    );
    expect(response.status).toBe(401);
  }
  const throttled = await fetch(`${installation.url}/api/auth/sign-in/email`, {
    method: "POST",
    headers: browserHeaders(installation.url),
    body: JSON.stringify({ email: identifier, password }),
  });
  expect(throttled.status).toBe(429);
  expect(Number(throttled.headers.get("Retry-After"))).toBeGreaterThan(0);
  await server.stop();
  const restarted = installation.serve(["--origin", installation.url]);
  await restarted.ready();
  const stillThrottled = await fetch(
    `${installation.url}/api/management/v1/credentials`,
    {
      method: "POST",
      headers: browserHeaders(installation.url, cookie),
      body: JSON.stringify({ label: "Valid proof", password }),
    },
  );
  expect(stillThrottled.status).toBe(429);
  await installation.advanceClock(300_001);
  await issue(installation.url, cookie, "After window");
});

test("local Owner recovery invalidates every Management Credential while preserving Connection credentials", async ({
  installation,
}) => {
  const ownerSetupResult = await installation.setupOwner(identifier, password);
  expect(ownerSetupResult.code).toBe(0);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const cookie = await login(installation.url);
  const first = await issue(installation.url, cookie, "First");
  const second = await issue(installation.url, cookie, "Second");
  const fixture = await upstreamFixture();
  try {
    const headers = {
      Authorization: `Bearer ${first.token}`,
      "Content-Type": "application/json",
    };
    const created = await fetch(
      `${installation.url}/api/management/v1/connections`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          name: "Kept account",
          providerName: "Memories",
          endpoint: fixture.endpoint,
          network: "internal",
          allowPlaintextCredentials: true,
          protocolVersion: "2026-07-28",
          credential: { type: "bearer", secret: "recovery-account-canary" },
        }),
      },
    );
    const connection = await created.json();
    expect(created.status).toBe(200);
    const status = await installation.status();
    await server.stop();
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
        "recovered-owner-password-canary",
      )
      .result();
    expect(recovered.code, recovered.stderr).toBe(0);
    const restarted = installation.serve(["--origin", installation.url]);
    await restarted.ready();
    const installationStatus = await installation.status();
    expect(installationStatus.installationId).toBe(status.installationId);
    for (const proof of [
      { Cookie: cookie },
      { Authorization: `Bearer ${first.token}` },
      { Authorization: `Bearer ${second.token}` },
    ]) {
      const ownerResponse = await fetch(
        `${installation.url}/api/management/v1/owner`,
        {
          headers: proof,
        },
      );
      expect(ownerResponse.status).toBe(401);
    }
    const fresh = await fetch(`${installation.url}/api/auth/sign-in/email`, {
      method: "POST",
      headers: browserHeaders(installation.url),
      body: JSON.stringify({
        email: identifier,
        password: "recovered-owner-password-canary",
      }),
    });
    expect(fresh.status).toBe(200);
    const freshCookie = fresh.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    const list = await fetch(
      `${installation.url}/api/management/v1/connections`,
      { headers: { Cookie: freshCookie } },
    );
    const listBody = await list.json();
    expect(listBody).toMatchObject([
      { id: connection.id, name: "Kept account" },
    ]);
    const probe = await fetch(
      `${installation.url}/api/management/v1/connections/${connection.id}/probe`,
      {
        method: "POST",
        headers: browserHeaders(installation.url, freshCookie),
        body: "{}",
      },
    );
    expect(probe.status).toBe(200);
    expect(
      fixture.calls.some(
        (call) => call.authorization === "Bearer recovery-account-canary",
      ),
    ).toBe(true);
  } finally {
    await fixture.close();
  }
});

test("Settings issues a credential once, retains failed input and changes Owner access", async ({
  installation,
  page,
}, testInfo) => {
  const ownerSetupResult = await installation.setupOwner(identifier, password);
  expect(ownerSetupResult.code).toBe(0);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  await page.goto(`${installation.url}/login`);
  await page.getByLabel("Email", { exact: true }).fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(`${installation.url}/connections`);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page
    .getByText("CLI access and advanced client setup", { exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "CLI access", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Credential name", { exact: true }).fill("Laptop");
  await page
    .locator("#credential-create")
    .getByLabel("Current password", { exact: true })
    .fill("wrong-password");
  await page
    .getByRole("button", { name: "Create credential", exact: true })
    .click();
  await expect(page.getByRole("alert").first()).toContainText("incorrect");
  await expect(page.getByLabel("Credential name", { exact: true })).toHaveValue(
    "Laptop",
  );
  await expect(
    page
      .locator("#credential-create")
      .getByLabel("Current password", { exact: true }),
  ).toHaveValue("wrong-password");
  await page
    .locator("#credential-create")
    .getByLabel("Current password", { exact: true })
    .fill(password);
  await page
    .getByRole("button", { name: "Create credential", exact: true })
    .click();
  await expect(
    page.getByLabel("New Management Credential", { exact: true }),
  ).toBeVisible();
  const token = await page
    .getByLabel("New Management Credential", { exact: true })
    .inputValue();
  expect(token).toMatch(/^pb_manage_/);
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(
    page.getByLabel("New Management Credential", { exact: true }),
  ).toHaveCount(0);
  await page.reload();
  await page
    .getByText("CLI access and advanced client setup", { exact: true })
    .click();
  await expect(page.getByText("Laptop", { exact: true })).toBeVisible();
  await expect(
    page.getByLabel("New Management Credential", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByLabel("Replacement password", { exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("settings-desktop.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: testInfo.outputPath("settings-mobile.png"),
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Revoke Laptop", exact: true })
    .click();
  await expect(page.getByText("Revoked", { exact: true })).toBeVisible();
  const ownerResponse = await fetch(
    `${installation.url}/api/management/v1/owner`,
    {
      headers: { Authorization: `Bearer ${token}` },
    },
  );
  expect(ownerResponse.status).toBe(401);
  await page
    .getByLabel("Email", { exact: true })
    .fill("replacement@example.test");
  await page
    .getByLabel("Replacement password", { exact: true })
    .fill("replacement-owner-password");
  await page
    .locator("#owner-change")
    .getByLabel("Current password", { exact: true })
    .fill(password);
  await page
    .getByRole("button", { name: "Change Owner credentials", exact: true })
    .click();
  await expect(page).toHaveURL(`${installation.url}/login`);
  await page
    .getByLabel("Email", { exact: true })
    .fill("replacement@example.test");
  await page
    .getByLabel("Password", { exact: true })
    .fill("replacement-owner-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(`${installation.url}/connections`);
});

test("authenticated CLI issues a one-time private credential and changes Owner credentials with request-local proof", async ({
  installation,
}) => {
  const ownerSetupResult = await installation.setupOwner(identifier, password);
  expect(ownerSetupResult.code).toBe(0);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const ownerCookie = await login(installation.url);
  const issued = await issue(installation.url, ownerCookie);
  const { join } = await import("node:path");
  const { readFile, stat } = await import("node:fs/promises");
  const cliDir = join(installation.directory, "cli");
  const enrollmentResult = await installation
    .launch(
      [
        "auth",
        "login",
        "--url",
        installation.url,
        "--profile",
        "laptop",
        "--cli-dir",
        cliDir,
        "--token-stdin",
        "--json",
      ],
      false,
      issued.token,
    )
    .result();
  expect(enrollmentResult.code).toBe(0);
  const target = ["--profile", "laptop", "--cli-dir", cliDir, "--json"];
  const newTokenPath = join(installation.directory, "new-private-token");
  const createInput = JSON.stringify({
    label: "Automation",
    days: 1,
    password,
  });
  const missingOutput = await installation
    .launch(
      ["credential", "create", ...target, "--input-stdin"],
      false,
      createInput,
    )
    .result();
  expect(JSON.parse(missingOutput.stderr).error.code).toBe(
    "SECRET_OUTPUT_REQUIRED",
  );
  const wrongProofPath = join(installation.directory, "wrong-proof-output");
  const wrongProofResult = await installation
    .launch(
      [
        "credential",
        "create",
        ...target,
        "--input-stdin",
        "--output",
        wrongProofPath,
      ],
      false,
      JSON.stringify({
        label: "Wrong proof",
        password: "incorrect-current-password-canary",
      }),
    )
    .result();
  const wrongProofError = JSON.parse(wrongProofResult.stderr).error;
  expect(wrongProofError.code).toBe("INVALID_CREDENTIALS");
  expect(wrongProofError.message).toContain("current Owner password");
  expect(wrongProofResult.stderr).not.toContain("Enroll again");
  expect(wrongProofResult.stderr).not.toContain(
    "incorrect-current-password-canary",
  );
  await expect(readFile(wrongProofPath)).rejects.toThrow();
  const created = await installation
    .launch(
      [
        "credential",
        "create",
        ...target,
        "--input-stdin",
        "--output",
        newTokenPath,
      ],
      false,
      createInput,
    )
    .result();
  expect(created.code, created.stderr).toBe(0);
  const fileContents = await readFile(newTokenPath, "utf8");
  const newToken = fileContents.trim();
  expect(newToken).toMatch(/^pb_manage_/);
  const fileInfo = await stat(newTokenPath);
  expect(fileInfo.mode & 0o777).toBe(0o600);
  expect(created.stdout + created.stderr).not.toContain(newToken);
  const listed = await installation
    .launch(["credential", "list", ...target])
    .result();
  expect(listed.code, listed.stderr).toBe(0);
  expect(JSON.parse(listed.stdout)).toHaveLength(2);
  const newCredential = JSON.parse(listed.stdout).find(
    (value: { label: string }) => value.label === "Automation",
  );
  const revoked = await installation
    .launch(["credential", "revoke", ...target, "--id", newCredential.id])
    .result();
  expect(revoked.code, revoked.stderr).toBe(0);
  const ownerResponse = await fetch(
    `${installation.url}/api/management/v1/owner`,
    {
      headers: { Authorization: `Bearer ${newToken}` },
    },
  );
  expect(ownerResponse.status).toBe(401);
  const browsers = await installation
    .launch(["owner", "logout-all", ...target])
    .result();
  expect(browsers.code, browsers.stderr).toBe(0);
  const changed = await installation
    .launch(
      ["owner", "change", ...target, "--input-stdin"],
      false,
      JSON.stringify({
        identifier: "cli-owner@example.test",
        password: "new-cli-owner-password",
        currentPassword: password,
      }),
    )
    .result();
  expect(changed.code, changed.stderr).toBe(0);
  const stale = await installation
    .launch(["connection", "list", ...target])
    .result();
  const staleError = JSON.parse(stale.stderr).error;
  expect(staleError.code).toBe("UNAUTHORIZED");
  expect(staleError.message).toContain("Enroll again");
  const remoteRecovery = await installation
    .launch(
      ["owner", "recover", ...target, "--yes", "--password-stdin"],
      false,
      "unused-owner-password",
    )
    .result();
  expect(JSON.parse(remoteRecovery.stderr).error.code).toBe("LOCAL_ONLY");
});

test("management rejects malformed JSON as an input failure before any Connection mutation", async ({
  installation,
}) => {
  const ownerSetupResult = await installation.setupOwner(identifier, password);
  expect(ownerSetupResult.code).toBe(0);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const ownerCookie = await login(installation.url);
  const issued = await issue(installation.url, ownerCookie);
  const headers = {
    Authorization: `Bearer ${issued.token}`,
    "Content-Type": "application/json",
  };
  const response = await fetch(
    `${installation.url}/api/management/v1/connections`,
    { method: "POST", headers, body: "{bad-json" },
  );
  expect(response.status).toBe(400);
  const responseBody = await response.json();
  expect(responseBody).toMatchObject({
    error: { code: "INPUT_INVALID" },
  });
  const list = await fetch(
    `${installation.url}/api/management/v1/connections`,
    { headers },
  );
  const listBody = await list.json();
  expect(listBody).toEqual([]);
});
